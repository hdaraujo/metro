# Play 016 — Personalized suggestions (the "Hugo profile")

## Context

The owner commutes between **Fernando Namora** and **Portagem** and wants the app to do the
checking he does by hand today. The play adds a **settings view** with one switch, **"Hugo
profile"**, off by default and remembered on the device. With it on, the app applies three fixed
rules; with it off, nothing changes for anyone.

`documentation/context/vision.md` and `tech.md` were already updated for this play (one built-in
owner profile; settings in `localStorage`; profile rules as pure functions in `domain/`, settings
view in `ui/`). The user declined a UI prototype, so the UI below is specified here and is final.

**Repositories touched: `metro` only** (the single attached repository; app code under `src/` and
`tests/`). No new dependency, no backend. The Developer must **not** edit anything under
`documentation/` (the Planner documents what shipped afterwards).

## Agreed behaviour (answers from the user)

All three rules need the profile **on**, the stops loaded and a **known location**
(`geo.status === 'located'`). Otherwise the app behaves exactly as with the profile off.

1. **Commute destination = the far end.** Compare the user's straight-line distance to Fernando
   Namora and to Portagem. Strictly closer to Fernando Namora → destination is **Portagem**;
   otherwise → destination is **Fernando Namora**. No radius: it applies anywhere.
2. **Highlight.** At whatever stop the sheet shows (nearest, profile-chosen or tapped), the
   **next two** listed buses whose trip **calls at the destination after this stop** are
   highlighted. "Listed" means after the sheet's direction filter. Fewer than two available →
   highlight what there is; none → nothing. Sheet only; the map is not changed.
3. **Highlighted buses are always visible.** The list stays at most 4 rows, soonest first, but the
   highlighted buses are always among them: they displace the latest non-highlighted rows.
4. **Minimised phone sheet.** Its single row is the **soonest highlighted bus**, falling back to
   the soonest bus in the chosen direction when none is highlighted.
5. **Stop choice near Loja do Cidadão / Aeminium.** When the **nearest stop** is one of these two,
   the default stop becomes whichever of the two has the **soonest bus that goes on to Fernando
   Namora**. Tie, or no such bus at either → the nearest stop stays.

Data facts this relies on (verified in `tests/fixtures/`): stop names are unique; Aeminium (S1/U1)
and Loja do Cidadão (S2/U2/U3) are 104 m apart, each ~350 m from Portagem; outbound trips run
… → Aeminium *or* Loja do Cidadão → Portagem → … → Fernando Namora → …. "Goes on to X" is decided
from each trip's stop sequence, **never from the `outbound`/`inbound` code** (the source has
swapped Ida/Volta before).

## Domain (`src/domain/`, pure, no DOM/React)

### `settings.ts` (new)
- `interface Settings { ownerProfile: boolean }`, `DEFAULT_SETTINGS = { ownerProfile: false }`,
  `SETTINGS_STORAGE_KEY = 'metro.settings'`.
- `parseSettings(raw: string | null): Settings` — tolerant: `null`, invalid JSON, a non-object, or
  a non-boolean `ownerProfile` all give the default for that field; unknown keys are ignored.
  Never throws.
- `serializeSettings(settings): string` — JSON.

### `buses.ts` (extend `upcomingArrivals`)
- Add optional `onwardStopId?: string` to `ArrivalsInput`. When given, a trip is listed only if it
  has a call at `onwardStopId` at an **index after** its boarding call at `stop` (the onward call
  may be the trip's last stop — alighting there is fine). Use the index of the `StopTime`
  returned by the existing `nextBoardingCall`. Everything else (horizon, order, fields) is
  unchanged; without the option the function behaves exactly as today.

### `ownerProfile.ts` (new)
- `OWNER_COMMUTE = { ends: ['Fernando Namora', 'Portagem'], alternatives: ['Loja do Cidadão', 'Aeminium'] } as const`
  — stops are matched by **exact name** (the source's own join key).
- `HIGHLIGHT_COUNT = 2`.
- `ownerStops(stops): OwnerStops | null` → `{ fernandoNamora: Stop; portagem: Stop; alternatives: Stop[] }`;
  `null` if any of the four names is missing (the profile then does nothing — no throw).
- `commuteDestination(position: LatLng, owner): Stop` — rule 1, with `haversineMeters` from
  `geo.ts`.
- `ownerPreferredStop({ nearest: Stop, owner, clock, tripsByDayType, now }): Stop` — rule 5.
  Returns `nearest` immediately unless it is one of `owner.alternatives`. Otherwise, for each
  alternative take `upcomingArrivals({ stop, clock, tripsByDayType, now, onwardStopId: owner.fernandoNamora.id })[0]`
  and return the other alternative only when its `arrivalAtStopSeconds` is **strictly smaller**
  than the nearest's (or the nearest has none).
- `highlightedTripIds(arrivals, commuteArrivals, count = HIGHLIGHT_COUNT): Set<string>` — the trip
  ids of the first `count` of `arrivals` that also appear in `commuteArrivals` (rule 2).
- `rowsWithHighlights<T extends { tripId: string }>(arrivals, highlighted: ReadonlySet<string>, maxRows): T[]`
  — rule 3: every highlighted arrival present in `arrivals`, plus the soonest others until
  `maxRows` rows, in the original order. With an empty set it equals `arrivals.slice(0, maxRows)`.

## UI (`src/ui/`)

### Settings state — `hooks/useSettings.ts` (new)
`useSettings(): { settings: Settings; update(patch: Partial<Settings>): void; saved: boolean }`.
Reads `localStorage` once in the `useState` initialiser and writes on `update`, both inside
`try/catch`. A failed read gives `DEFAULT_SETTINGS`; a failed write keeps the new value in memory
for the session and sets `saved = false` (initially `true`). This is the only persisted UI state.

### `App.tsx`
- `const { settings, update, saved } = useSettings()`; `settingsOpen` state (not persisted).
- `owner = settings.ownerProfile && network ? ownerStops(network.stops) : null` (memoised on both).
- **Default stop.** Keep `nearest` as is. Add
  `preferred = owner && nearest ? ownerPreferredStop({ nearest: nearest.stop, … }) : null` and
  `defaultStop: { stop, distanceMeters, kind: 'nearest' | 'profile' } | null` — the preferred stop
  with `kind: 'profile'` and `haversineMeters(position, stop.coords)` when it differs from the
  nearest, otherwise the nearest with `kind: 'nearest'`.
- Replace every downstream use of `nearest`/`nearestId` by `defaultStop`/its id: the `selected`
  rule (a selection equal to the default stop is not "selected"), `stop`, the default-view points
  in `fit`, `selectStop` (tapping the default stop clears the selection; tapping the true nearest
  stop while the profile shows the other one *selects* it), and the last sheet branch. `readyToFit`
  keeps using `nearest`.
- Sheet label and `MapView`'s `stopKind`: `'selected'`, else `defaultStop.kind`.
- **Commute arrivals.** `destination = owner && position ? commuteDestination(position, owner) : null`;
  `commuteArrivals = stop && destination ? upcomingArrivals({ stop, clock, tripsByDayType, now, onwardStopId: destination.id }) : []`
  (memoised like `arrivals`); pass it to `NearestStopContent`.
- Render `<SettingsButton>` and `<SettingsView>` (below). Camera, direction filter, smart zoom and
  the map's buses are otherwise untouched; a change of the profile-chosen stop moves the stop
  marker and the sheet but **never the camera**, like a position update.

### Stop kind — `map/markers.ts`, `sheet/NearestStopContent.tsx`
- `StopKind = 'nearest' | 'selected' | 'profile'`; export
  `STOP_KIND_LABELS = { nearest: 'Nearest stop', selected: 'Selected stop', profile: 'Profile stop' }`
  and use it for the marker's `aria-label` (`Profile stop: Aeminium`), the sheet region's
  `aria-label`, and the eyebrow (`// PROFILE STOP`).

### Highlighted rows — `sheet/NearestStopContent.tsx`, `sheet/ApproachingBuses.tsx`
- `NearestStopContent` takes `commuteArrivals` and computes
  `highlighted = highlightedTripIds(shown, commuteArrivals)` from the direction-filtered `shown`.
- Expanded: `ApproachingBuses` takes `highlighted` and renders
  `rowsWithHighlights(buses, highlighted, MAX_ROWS)` instead of `buses.slice(0, MAX_ROWS)`.
- Minimised: the row is `shown.find((a) => highlighted.has(a.tripId)) ?? shown[0]`.
- `BusRow` gets `highlighted?: boolean`: adds class `bus-list__row--highlighted` and prefixes the
  visually hidden text with `highlighted for your commute, `.

### Settings entry point and view
- `icons.tsx`: add `GearIcon` (the Lucide "settings" glyph: gear outline + `<circle cx="12" cy="12" r="3"/>`)
  and `CloseIcon` (`M18 6 6 18` / `m6 6 12 12`), through the existing `Icon` wrapper.
- `chrome/SettingsButton.tsx` (new): `<button type="button" aria-label="Settings">` with
  `GearIcon size={22}`.
  - **Phone:** floating at the top right (`top`/`right: var(--gutter-phone)`), 48×48, same look as
    the locate button (surface, hairline border, `--radius-floating`, `--shadow-button`), icon
    colour `--color-text-secondary`.
  - **Desktop:** inside the panel, right of the "Metro" title. `Sheet` gets an optional
    `action?: ReactNode` prop rendered in a new `.panel__header` flex row (title left, action
    right); there the button is 36×36, borderless, transparent.
- `settings/SettingsView.tsx` (new): props `open`, `onClose`, `settings`, `onChange(patch)`,
  `saved`. A native **`<dialog>`** opened with `showModal()` from an effect (and `close()` when
  `open` turns false), `onClose={onClose}` so Esc works, a click on the backdrop closes it, focus
  returns to the settings button natively. Rendered inside `.app`. Content, top to bottom:
  1. Header row: `<h2 id="settings-title">Settings</h2>` (narrow font, 24px/700) and a 48×48
     **"Close settings"** button (`CloseIcon`); the dialog is `aria-labelledby="settings-title"`.
  2. Eyebrow `// PROFILE` (existing `.eyebrow`).
  3. One setting row: left, `<label for="setting-owner-profile">Hugo profile</label>` (16px/600)
     over a description (14px, `--color-text-secondary`, id used by `aria-describedby`):
     "For Hugo's commute between Fernando Namora and Portagem. Highlights the next two buses
     towards the other end of the commute and, near Loja do Cidadão or Aeminium, shows the stop
     with the soonest bus to Fernando Namora. Needs your location." Right, the switch:
     `<input id="setting-owner-profile" type="checkbox" role="switch" class="switch">`, checked =
     `settings.ownerProfile`.
  4. Note (12px, `--color-text-muted`): "Remembered on this device." or, when `saved` is false,
     "This setting could not be saved on this device. It will reset when you close the app."
  - **Phone:** the dialog fills the viewport (100vw × 100dvh, no radius, padding 16px 20px).
    **Desktop** (`.app[data-layout='desktop'] .settings`): a centred 420px card,
    `--radius-panel`, `--shadow-panel`, padding 20px 24px 24px, backdrop `rgba(20, 22, 26, 0.4)`.

### Styles — `styles/tokens.css`, `styles/app.css` (plain CSS, existing tokens)
- New token `--color-highlight-bg: #edf2f8` (the blue at ~8%; muted text keeps ≥ 4.5:1 on it).
- `.bus-list__row--highlighted`: `background: var(--color-highlight-bg)`,
  `box-shadow: inset 3px 0 0 var(--color-blue)`, `border-radius: var(--radius-control)`,
  `margin: 0 -8px; padding: 0 8px` (so the time columns stay aligned with the other rows); its
  `.bus-list__arrival` uses `--color-text-secondary`.
- `.switch`: `appearance: none`, 48×28 track (`--color-icon-disabled` off, `--color-blue` on,
  fully rounded), 22px white thumb moving 20px, 120 ms transition, none under
  `prefers-reduced-motion`; the global `:focus-visible` outline applies.
- `.settings-button`, `.panel__header`, `.settings*`, `.setting*` as described above.

## Tests

**Vitest (next to the code, fixtures only; clock `2026-09-23T09:44:00Z` = 10:44 Lisbon):**
- `settings.test.ts`: defaults for `null`/garbage/wrong types, round trip, unknown keys ignored.
- `buses.test.ts` (`onwardStopId`): Portagem → Fernando Namora lists only `u1-DU-0-852` (3:04),
  `u1-DU-0-585`, `u1-DU-0-967`…; Fernando Namora → Portagem starts `u1-DU-1-539`, `u1-DU-1-541`;
  onward = the stop itself → `[]`; an onward call at the trip's last stop counts (Portagem →
  Coimbra B includes `u1-DU-1-823`); omitted option = today's result.
- `ownerProfile.test.ts`: `ownerStops` (resolved; `null` when a name is missing);
  `commuteDestination` (at Fernando Namora → Portagem; at Portagem, Aeminium → Fernando Namora);
  `ownerPreferredStop` (nearest Portagem → Portagem; nearest Loja do Cidadão at 10:44 → Aeminium,
  whose U1 leaves 10:45:47 while Loja has none in the sample; synthetic trips for "other sooner",
  tie → nearest, none → nearest); `highlightedTripIds` (first two matches, respects the given
  list, fewer than two); `rowsWithHighlights` (empty set = slice; a highlighted 6th arrival
  displaces the 4th; order preserved).

**Playwright (`tests/e2e/`, mobile + desktop):** move the shared stubs (`fixture`, `FIXTURES`,
`stubNetwork`, the clock and `NEAR_PORTAGEM` constants) from `map.spec.ts` to
`tests/e2e/support.ts`, and add `settings.spec.ts`:
- Near Portagem, profile off by default: no `.bus-list__row--highlighted`. Open **Settings**, the
  "Hugo profile" switch is unchecked; check it, close → rows 0 and 2 ("to Vale das Flores") are
  highlighted, rows 1 and 3 are not. Reload → still on. Switch off → no highlight.
- Profile preset with `addInitScript` (`localStorage['metro.settings'] = '{"ownerProfile":true}'`):
  - at Fernando Namora (40.203989, −8.4009): rows 1 and 2 ("to Coimbra B", 10:58 and 11:12) are
    highlighted; on mobile, the minimised sheet's single row is "to Coimbra B" and highlighted;
  - at Loja do Cidadão (40.21035, −8.432479): region "Profile stop", eyebrow `// PROFILE STOP`,
    heading "Aeminium", marker "Profile stop: Aeminium"; turning the profile off shows
    "Nearest stop" / "Loja do Cidadão".
- `Storage.prototype.setItem` made to throw: the switch still works for the session and the
  "could not be saved" note shows.
- Every existing test must pass unchanged (the profile is off by default).

## Verification

In the `metro` worktree: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
By hand with `npm run dev` and DevTools → Sensors → Location: Portagem (40.207526, −8.430654),
Fernando Namora (40.203989, −8.4009), Loja do Cidadão (40.21035, −8.432479), Aeminium
(40.209955, −8.433587). Check: switch off = today's app; switch on = highlights towards the far
end, the direction filter still wins, the profile stop flips between Aeminium and Loja do Cidadão
as buses leave, tapping the other stop selects it, tapping away returns to the profile stop, the
setting survives a reload, and the settings view works with the keyboard (Tab, Space, Esc) on
phone and desktop widths.
