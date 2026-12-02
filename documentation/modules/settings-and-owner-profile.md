# Settings and the owner profile

Metro has one setting: the **"Hugo profile"** switch, off by default. Off, the app behaves the
same for everyone. On, it applies fixed rules for the owner's commute between **Fernando Namora**
and **Portagem**: it highlights the next buses towards the other end of the commute, and near
Loja do Cidadão or Aeminium it shows the stop with the soonest bus to Fernando Namora instead of
the nearest one. The profile only chooses *what to show* from the same timetable facts; it never
recommends when to leave.

- `src/domain/settings.ts` and `src/domain/ownerProfile.ts`: pure logic.
- `src/ui/hooks/useSettings.ts`, `src/ui/settings/SettingsView.tsx`,
  `src/ui/chrome/SettingsButton.tsx`: storage and UI.
- `App.tsx` wires the rules into the shown stop and the sheet (see `map-screen.md`).

## Settings storage

Settings are the **only UI state the app persists**. Everything else (selected stop, direction
filter, minimised sheet, whether the settings view is open) starts fresh on every visit.

- They live in `localStorage` under `metro.settings` (`SETTINGS_STORAGE_KEY`) as JSON:
  `{"ownerProfile":true}`.
- **Reading never fails.** `parseSettings` gives the default for anything it cannot use: nothing
  stored, invalid JSON, a non-object, or a field of the wrong type. Unknown keys are ignored.
  `useSettings` reads once, when the app starts; if `localStorage` itself throws (blocked storage,
  some private windows), the app runs with the defaults.
- **A failed write keeps the new value for the session.** `useSettings` returns
  `{ settings, update, saved }`. `saved` reports the last write only: it starts `true` (even when
  the read failed) and turns `false` when a write throws; the setting then works until the app is
  closed and the settings view says so.
- `serializeSettings` writes the known fields only. Adding a setting means touching `Settings`,
  `DEFAULT_SETTINGS`, `parseSettings` and `serializeSettings` together.

## Settings view

- **Entry point.** A gear button named "Settings" (`SettingsButton`). On the phone it floats at
  the top right, 48×48, styled like the locate button. On desktop it sits in the panel's header,
  right of the "Metro" title, as a 36×36 borderless icon button; `Sheet` takes it through its
  `action` prop (panel variant only).
- **The view** is a native `<dialog>` opened with `showModal()`, so the browser makes the page
  behind inert, closes it on Esc and returns focus to the gear button. An effect keeps the dialog
  in step with the `open` prop. The view also closes with its "Close settings" button and, on
  desktop, with a click on the backdrop.
  - **Phone:** it fills the viewport (`100dvh`), with a transparent backdrop.
  - **Desktop:** a centred 420px card over a dimmed backdrop, as tall as its content.
- **Content:** the "Settings" title, the eyebrow `// PROFILE`, and one row with the "Hugo profile"
  label, a description of what the profile does ("… Needs your location.") and the switch. The
  switch is a checkbox with `role="switch"`, described by that text. Below, a note: "Remembered on
  this device.", or, when `saved` is false, "This setting could not be saved on this device. It
  will reset when you close the app." (`role="status"`, so it is announced).
- A change applies immediately; the map and sheet behind the view update while it is still open.

Things to keep when touching it:

- The dialog is rendered **inside `.app`**, because its desktop styles hang off
  `.app[data-layout='desktop'] .settings`. Moving it to a portal loses them.
- `display` is set on `.settings[open]`, not on `.settings`: setting it unconditionally shows the
  closed dialog.
- The desktop card uses `height: fit-content`. With `auto`, a modal dialog stretches between its
  top and bottom insets to the full window height.
- A click on the backdrop and a click on the dialog's own padding both have the dialog as their
  target. `SettingsView` tells them apart by comparing the click's coordinates with the dialog's
  box, and only closes on a click outside it.

## The owner profile

### When it applies

All of the rules need three things: the switch **on**, the stops **loaded**, and a **known
location**. Without a location the app behaves exactly as with the profile off, including while
a stop is selected.

The commute's four stops are found by **exact name** (`OWNER_COMMUTE`: the ends `Fernando Namora`
and `Portagem`, the alternatives `Loja do Cidadão` and `Aeminium`), since the name is the source's
own join key. If any of the four is missing from the data, `ownerStops` returns `null` and the
profile does nothing: no error, and the switch still shows on. **A stop renamed by the source
silently turns the profile off.**

### Commute destination

The destination is **the far end** (`commuteDestination`): strictly closer to Fernando Namora, in
a straight line, means Portagem; anywhere else, including an exact tie, means Fernando Namora.
There is no radius, so it applies anywhere in the city. It is decided from the **user's
position**, never from the shown stop.

### Highlighted buses

At whatever stop the sheet shows (nearest, profile or selected), the profile highlights the
**next two** listed buses (`HIGHLIGHT_COUNT`) that **go on to the destination**.

- **"Goes on to"** means the trip calls at the destination *after* its boarding call at this stop
  (`upcomingArrivals` with `onwardStopId`, see `timetable-and-estimates.md`). It is decided from
  each trip's stop sequence, **never from the `outbound`/`inbound` code**: the source has swapped
  Ida and Volta before. At the destination itself, or at a stop past it, nothing is highlighted.
- **The direction filter wins.** `highlightedTripIds` picks from the list *after* the sheet's
  direction filter, so a filter that hides the commute buses leaves nothing highlighted, and it
  never brings a filtered-out bus back.
- Fewer than two such buses within the 90-minute horizon: what there is is highlighted. None:
  nothing is.
- **Highlighted buses are always visible.** The list stays at most 4 rows, soonest first, but
  `rowsWithHighlights` keeps every highlighted bus among them: they displace the *latest*
  non-highlighted rows. With nothing highlighted this is the plain first four.
- **Minimised phone sheet.** Its single row is the soonest highlighted bus, or the soonest bus in
  the chosen direction when none is highlighted.
- **Look.** A highlighted row (`.bus-list__row--highlighted`) has a pale blue background
  (`--color-highlight-bg`), a 3px blue bar on its left edge and a darker arrival time. Its
  negative margin and padding cancel out, so its time columns stay aligned with the other rows.
  Screen readers get "highlighted for your commute, " before the row's arrival text.

### Profile stop

Aeminium (S1, U1) and Loja do Cidadão (S2, U2, U3) are about 100 m apart, and either may have
the next bus towards Fernando Namora. When the **nearest stop is one of the two**,
`ownerPreferredStop` compares each one's soonest bus that goes on to Fernando Namora and shows the
stop where it comes **strictly sooner**. A tie, or no such bus at either within the horizon, keeps
the nearest stop. Anywhere else the nearest stop is kept.

- When the chosen stop is not the nearest one, it is the **profile stop**: the sheet's region and
  the stop marker are labelled "Profile stop", the eyebrow reads `// PROFILE STOP`, and the
  distance is the user's distance to that stop. When the rule picks the nearest stop itself,
  nothing changes and it stays the "Nearest stop".
- The profile stop takes the nearest stop's place everywhere (the *default stop* in
  `map-screen.md`): tapping away returns to it, tapping it clears a selection, and the default
  view frames it. Tapping the true nearest stop *selects* it, like any other stop.
- **It is re-evaluated every second**, so it flips between the two stops as buses leave, with no
  action from the user. A flip moves the stop marker and the sheet but **never the camera**, like
  a position update, and the direction filter falls back to both directions because the shown
  stop changed.
- Until the trips have loaded there is no bus to compare, so the nearest stop is shown first and
  the profile stop takes over when they arrive.
- This rule always looks for buses to **Fernando Namora**. It does not use the commute
  destination, though near these two stops the destination is Fernando Namora anyway.

### What the profile leaves alone

The map: bus markers, their countdown tags and dimming follow the shown stop as usual and carry
no highlight. Smart zoom still frames the soonest approaching bus per direction. The Scheduled
labelling is unchanged, since highlighted buses are the same timetable estimates.

## Tests

- **Unit** (`settings.test.ts`, `ownerProfile.test.ts`, the `onwardStopId` cases in
  `buses.test.ts`), on the recorded fixtures at the usual weekday 10:44.
- **End to end** (`tests/e2e/settings.spec.ts`), at three positions: near Portagem, at Fernando
  Namora and at Loja do Cidadão. A test starts with the profile already on by writing
  `metro.settings` in an init script.
- The profile-stop tests rely on the trimmed weekday sample having **no trip through Loja do
  Cidadão**, while a U1 to Vale das Flores leaves Aeminium at 10:45:47. Re-recording the sample
  can change which stop is preferred.
- Selecting the true nearest stop while a profile stop is shown has no end-to-end test.
