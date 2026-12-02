# Timetable data and bus estimates

There is no backend. The browser fetches the Metro Mondego timetable ("Horários Metrobus")
directly, because the source allows cross-origin requests. Bus positions are **estimated from the
timetable**. Every estimate carries `source: 'scheduled'`, and the UI always marks it as estimated (see
`map-screen.md` for how).
There is no live feed yet.

The code is split in two:
- `src/sources/metrobusTimetable.ts` is the only code that knows the source's format.
- `src/domain/` holds pure logic with no DOM or React code.

## Source adapter

The files are fetched from `https://planearviagem.metromondego.pt/data/`. The data is
undocumented, has no stated licence, and may change without notice.

| File | Becomes | Notes |
| --- | --- | --- |
| `stops.json` | `Stop[]` | 39 stops. Names are unique. Câmara, Mercado and República each exist twice, as `(asc)` and `(desc)` stops, one per direction. |
| `route-shapes.json` | `Shape[]`, and the colour of each line | One shape per line and direction. Points are `[lat, lng]` in the source and `{lat, lng}` in the domain. |
| `trips-{DU,Sab,Dom}.json` | `Trip[]` | About 600 KB each. Trips reference stops **by name**. Times can run past `24:00` for trips after midnight. |

Things to know about the adapter:
- **Direction codes.** In the domain, `outbound` comes from `Ida` in the shapes and `P-S` in the
  trips, and `inbound` comes from `Volta` and `S-P`. A shape is looked up by `(line, direction)`,
  never by parsing its id.
- **Format errors.** A required field that is missing or has the wrong type throws
  `SourceFormatError`, which fails loudly when the source format changes. The exception is a trip
  with an unknown stop name or an unknown direction: that trip is skipped, with one
  `console.warn` for each distinct problem.
- **Load order.** Stops and shapes (together, the `Network`) are fetched first, so the nearest
  stop never waits for the trips. The trips load afterwards, one day type at a time, and only the
  day types needed right now are fetched.
- **Refreshing.** The network and the trips are re-fetched every 6 hours while the app is open.
  If a refresh fails, the last good data is kept. If a day type's trips fail to load, that day type
  is retried after 60 s.
- **`fetchedAt` is usually "now".** It is meant to come from the response's `Date` header. That
  header is not CORS-safelisted, so browsers usually hide it, and the adapter falls back to the
  current time. As a result, the "Timetable data from … may be out of date" note, which appears
  after 24 hours, rarely shows.

## Time and day types

- Timetable times are Europe/Lisbon wall-clock time, counted in seconds since the service day's
  midnight (`lisbonTime.ts`, which uses `Intl` with no date library).
- `dayTypeFor(date)` picks the timetable. Portuguese national public holidays and Sundays use
  `Dom`, Saturdays use `Sab`, and every other day uses `DU`. The holidays are the ten fixed dates,
  plus Good Friday, Easter Sunday and Corpus Christi, which are computed from Easter.
- The Coimbra municipal holiday (4 July) is deliberately **not** treated as a holiday. It is an
  open question whether Metrobus runs its Sunday timetable that day.
- Before 04:00 in Lisbon, yesterday's service day is also considered, with its times offset by
  24 h, so that trips running after midnight are found.

## Nearest stop

The nearest stop is the one with the smallest straight-line (haversine) distance from the user.
Every stop is considered, including suburban-only ones. Ties go to the lower `id`. There is no
walking-distance or routing logic, which the vision rules out.

## Buses in service

`busesInService` in `buses.ts` estimates **every bus running right now** across the whole
network. It takes the nearest stop, or `null` when none is known yet, and returns one
`BusPosition` per trip:

1. **In service.** A trip is in service, on today's service day (or on yesterday's before 04:00),
   when it **has left its first stop** and **has not reached its last**. A trip that has not left
   its first stop has no position, so it is not on the map; the sheet's list still has it (see
   [Upcoming arrivals](#upcoming-arrivals)). If the same `tripId` turns up on both service days,
   today's is kept.
2. **Position.** The bus is placed along its line's shape. Each of the trip's stops is projected
   onto the shape in order, and each projection only searches the shape from the previous stop's
   segment onwards, so the distances never decrease. This keeps stops that sit beside the line,
   such as the asc/desc pairs, on the correct stretch. The distance along the shape is then
   interpolated linearly in time between the scheduled stop times on either side of now. Stop
   distances are memoised for each shape and stop sequence. The `(line, direction)` → shape
   lookup is built once for each shapes map (in a module-level `WeakMap`), because the function
   runs every second over about 450 weekday trips.
3. **Robustness.** A trip is silently skipped if it has no shape, if no position can be
   estimated, or if it references a stop that is not known. One bad trip must never blank the map.
4. **Countdown.** When a stop is given, a bus is *approaching* if its trip has a **boarding call**
   at that stop later than now: any call except the one at the trip's last stop, where the bus
   ends its run and no one can board. The countdown uses the first such call. That bus gets
   `towardsStopId` and `arrivalAtStopSeconds`, the whole seconds until the scheduled call, always
   at least 1. Every other bus has `null` in both fields. That covers buses that have passed the
   stop, buses that never call there, buses ending their trip there, and every bus when there is
   no stop.
5. **Order (deterministic).** Approaching buses come first, soonest first. The rest follow,
   ordered by line. Ties are broken by `tripId`. `approachingBuses()` keeps only the approaching
   buses, in the same order. `soonestPerDirection()` takes that list and keeps the first bus of
   each `direction` (so at most two, soonest first); those are the buses smart zoom frames.

Each bus also carries the trip's `destination` as it appears in the data, `source: 'scheduled'`,
and `at`, the time of the estimate.

## Upcoming arrivals

`upcomingArrivals` in `buses.ts` builds the sheet's list for a stop straight from the timetable,
separately from the buses on the map. It returns one `StopArrival` per trip: the trip's next
boarding call at the stop (the same rule as the countdown above) later than now and at most
`UPCOMING_HORIZON_SECONDS` (90 minutes) away, soonest first, ties broken by `tripId`. Each one has
`arrivalAtStopSeconds` (always at least 1), `arrivalAt`, the trip's `destination`,
`source: 'scheduled'` and `at`. Today's and, before 04:00, yesterday's service days are both searched, as for the buses.

- **Trips that have not started count.** A bus still waiting at its terminus is listed as soon as
  it is among the next to call at the stop, not only once it departs. Before this, the list was
  built from the buses in service, so a bus due sooner than those already listed appeared only
  when its trip started, and the list's first bus was missing or wrong at about 12% of stop and
  time combinations on a weekday.
- **At a terminus,** the list has the buses departing from it and never those ending their run
  there.
- **`arrivalAt`** is the scheduled instant of the call, UTC ISO 8601, computed as `now` floored
  to the whole second plus `arrivalAtStopSeconds`. It is derived from the countdown rather than
  from the timetable's clock time, so the sheet's arrival time and countdown always agree; the
  flooring keeps the milliseconds of `now` from shifting it (`clock.seconds` is whole seconds).
  Calls past midnight on the previous service day (for example `25:21:42`) land on the next
  calendar day, not 24 hours off. Only `StopArrival` has it; `BusPosition` and the map markers
  carry countdowns only.
- **The horizon** is longer than any trip (about 70 minutes), so every bus in service that is
  heading to the stop is within it. It keeps the first bus of the morning from being listed hours
  ahead in the middle of the night.
- **`onwardStopId` (optional)** keeps only the trips that **go on to** another stop: those with a
  call at it *after* their boarding call at this stop. The onward call may be the trip's last
  stop, since a rider can alight there. It is decided from the trip's stop sequence, never from
  its `outbound`/`inbound` code, which the source has swapped before. Order, horizon and fields
  are unchanged, and the result is always a subset of the unfiltered list; when the onward stop
  is the stop itself, it is empty. The owner profile is its only user (see
  `settings-and-owner-profile.md`).

`countdown.ts` formats the countdowns:
- `formatCountdown` gives `M:SS` with uncapped minutes: `184` → `3:04`, `3785` → `63:05`. Negative
  values clamp to `0:00`.
- `spokenCountdown` gives the screen-reader text: `184` → "3 minutes 4 seconds", `61` → "1 minute
  1 second", `120` → "2 minutes".

## Line colours

Line colours come from the data (S1 `#0080FF`, S2 `#FF0000`, U1 `#2B6CC4`, U2 `#FF5349`,
U3 `#00FF40`). `readableTextColor` chooses white or `#14161a` text, whichever has the higher
WCAG contrast ratio. With the current colours, **only U1 gets white text**. S1, S2, U2 and U3
all get dark text, which is correct by contrast even though it may look unexpected on the red and
blue lines.
