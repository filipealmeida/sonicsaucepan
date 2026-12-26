# Sonic Saucepan

Sonic Saucepan is a Web and Android audio application that allows users to visually build chord progression loops using a graph-based state machine. It requires zero musical background, acting as a sandbox for sonic exploration. iOS native support is not implemented.

## Local Validation And CI

Use stable Rust and Node.js 22 (the Node version used in CI). On Ubuntu,
Rust workspace tests also need the audio build dependencies:

```bash
sudo apt-get update
sudo apt-get install -y libasound2-dev pkg-config
```

From the repository root, validate contract fixtures and the Rust workspace:

```bash
bash scripts/check_contract_fixtures.sh
cargo test --workspace
```

For the WASM API contract, install `wasm-pack` and the
`wasm32-unknown-unknown` Rust target, then run `bash scripts/check_wasm_contract.sh`
from the repository root. CI runs this alongside the fixture drift check.

From the repository root, install frontend dependencies and run all frontend checks:

```bash
cd frontend
npm ci
npm test
npx playwright install chromium
npm run test:e2e
npm run typecheck
npm run build
npm run test:e2e:production
```

`npm test` runs `node --test tests/*.test.mjs` using Node's built-in test
runner and the existing TypeScript dependency; no additional test dependencies
are required. `npm run typecheck` runs `tsc --noEmit` against the frontend
source configuration, separately from Vite's production build.
`npm run test:e2e` runs the Playwright browser journeys at desktop and mobile
viewport sizes against a dedicated local Vite server. Install Chromium once
with the command above (on Linux, use `npx playwright install --with-deps chromium`
if browser system libraries are missing).
`npm run test:e2e:production` typechecks and builds first, then runs the same
journeys against Vite preview of the production assets.

The app uses local system sans-serif and serif fonts rather than downloading
Google Fonts. Once loaded, its workspace and local audio can be used without
network access. A web reload while offline is not guaranteed: there is no
service worker or offline installation cache. Saved data depends on browser
storage; do not clear site data if it contains loops you need.

On Android, app data is excluded from cloud backup and device-to-device
transfer, so saved loops and settings should not be expected to restore on a
replacement device or after reinstalling. Existing backups from older app
versions are not deleted by this change.

On pull requests and pushes to `main`, `.github/workflows/contracts.yml`
continues to check contract fixtures. `.github/workflows/ci.yml` runs Rust
workspace tests and, in a separate job, frontend Node and browser tests,
typechecking, and a production build.

### Frontend module boundaries

The entry point in `frontend/src/main.ts` composes application state, playback,
event handlers and the remaining panels. Shared state types live in
`app-state.ts`; `persistence.ts` validates storage without importing the entry
point. `chord-catalog.ts` owns chord identity and key transposition, and
`loop-graph.ts` owns graph transitions. Graph geometry and placement are in
`graph-geometry.ts`, `graph-edges.ts`, `graph-placement.ts`, and
`graph-forces.ts`. `metronome-audio.ts` renders metronome sounds and
`midi-ports.ts` handles port discovery; playback scheduling and device lifecycle
remain in the entry point. `settings-modal.ts`, `diagram-rendering.ts`, and
`webgl-stage.ts` render their respective UI pieces; event binding and focus
management remain in the entry point. Extracted modules do not import `main.ts`.

## Frontend Build And Deploy Commands

All frontend commands run from the `frontend` directory.

### Install dependencies

```bash
cd frontend
npm install
```

### Web target

- Start local development server:

```bash
npm run dev
```

- Create production web build:

```bash
npm run build
```

- Preview the production web build locally:

```bash
npm run preview
```

Vite defaults to relative asset URLs (`./`); `VITE_BASE` can override this for
web deployments. Serve the built directory at that base, including its
`assets` directory. Android sync explicitly builds with `--base=./` regardless
of `VITE_BASE`, so the Capacitor WebView loads its bundled assets locally.

### Android target

- Build web assets and sync into Capacitor Android project:

```bash
npm run android:sync
```

- Open Android project in Android Studio:

```bash
npm run android:open
```

- Build debug APK:

```bash
npm run android:apk:debug
```

- Build release APK:

```bash
npm run android:apk:release
```

- Build release Android App Bundle (distribution target for Play Store):

```bash
npm run android:bundle:release
```

- Build debug APK, install on first authorized USB Android device, and launch app:

```bash
npm run android:install:usb
```

### iOS target

iOS native is **unsupported**: there is no `frontend/ios` Capacitor/Xcode
project or `@capacitor/ios` dependency. Do not advertise an iOS app or treat a
Safari browser run as a native iOS deployment. Implementing iOS would require
a deployable project, native MIDI/lifecycle integration, signing, and device
verification; it is deliberately outside the current supported targets.

### Platform smoke tests

See [the smoke-test matrix and release checklist](docs/platform-smoke-tests.md)
for Web Audio, MIDI, Android lifecycle, screen wake, and audio routing.
From `frontend`, `npm run check:build` checks types and the production web
build; `npm run check:android` also syncs Capacitor and builds debug/release
APKs and the release AAB. CI runs these build-only gates separately from
browser journeys; an unsigned release artifact is not evidence of deployment.

Playback is foreground-only: hiding the browser tab or pausing the Android
activity stops scheduling, suspends local audio, and sends MIDI All Notes Off
on configured channels. Return and tap **Play** to restart; playback does not
automatically resume. The app does not acquire a screen wake lock, provide
background audio service, or select audio output devices. Use OS screen-timeout
and routing settings. Audio/MIDI errors appear as actionable status in the
header (including full view) and MIDI failures leave local audio available.

### Chord catalog formats

The frontend uses `assets/chords/chord_strategy_A1.json`: `families` is the unchanged Original palette and `styles` contains the new palettes. Its intervals are one-based semitone offsets (1 is the root, 5 a major third). New chord IDs must remain stable for saved loops. The Rust core instead interprets intervals as one-based major-scale degrees; the frontend catalog is not interchangeable with Rust's catalog format, and Rust does not consume the frontend `styles`.

More precisely, frontend `intervals: [1, 5, 8, 12]` from C produces MIDI
`[60, 64, 67, 71]`; Rust/WASM needs `[1, 3, 5, 7]` for those notes.
Rust degrees follow the major scale even for a chord named `m7`: 1, 2, 3, 4,
5, 6, 7, 8 and 9 are 0, 2, 4, 5, 7, 9, 11, 12 and 14 semitones
above the root. Names and numeral case do not alter chord quality. Use
`midi_notes` for chromatic voicings that cannot be expressed as major-scale
degrees. Degree order is retained, so `[3, 5, 8]` gives a first inversion.

For frontend playback, explicit `tones` take precedence, otherwise offsets use
the explicit root or the note at the start of the name; offsets are deduplicated
and sorted. A catalog chord with a numeral has its root and name transposed from
C when the central tone changes; explicit `tones`, if present, are not
transposed. Rust instead uses explicit `midi_notes` first, then a fixed
`root`, then a major-scale `numeral` relative to `central_tone`, and finally
the central tone itself. Explicit Rust roots do not transpose with the central
tone. Both anchor the chosen root in the requested/base fourth octave for these
examples; Rust accepts a `base_octave` parameter.

The WASM `validate_chord_catalog[_enveloped]` and
`resolve_chord_json[_enveloped]` APIs use the Rust convention, as do the v1
DTOs in `contracts/ss_api_v1.ts`. Both legacy formats are unversioned and share
field names: validation cannot detect that frontend offsets were supplied to
Rust, so passing a frontend catalog or chord to these APIs can silently produce
different notes. Do not interchange them. No shared catalog format or automatic
migration is introduced here.

`contracts/fixtures/interval_cases.json` records independent expected notes for
both conventions. Rust, frontend and WASM tests use these cases; regenerate v1
response fixtures with `cargo run -p ss_cli --bin generate_contract_fixtures`
and check them with `bash scripts/check_contract_fixtures.sh`.

All styles share a playback registry; the active style only filters the picker. Original definitions receive content-based `original-v1:` identities before transposition. Name-only legacy nodes resolve against Original in the record's central tone, retaining the original frontend sound even when a label is misleading (for example, Original's Bdim7 has offsets 0, 3, 6, 10). Definitions and IDs must remain available and immutable once saved; changed voicings require new identities, not edits to existing definitions. Picker array positions are not playback identities.

The workspace and saved loops store `activeStyleId` separately from their chords. Records without it use Original. An unavailable style is shown explicitly with no picker choices until another style is chosen; existing graph chords remain resolvable across every style. No Rust API or interval-contract migration is performed.

Browser storage is validated field by field. Malformed nodes and saved-loop entries do not discard healthy siblings; missing settings use defaults, and unavailable style/chord identities remain explicit rather than changing their sound. A visible storage status reports read errors, repaired data, and quota or privacy-mode write failures. Only the workspace graph has a session-storage backup (limited to the current tab); saved loops require a successful local-storage write before the app reports a save or proceeds with a requested save-before-load.

## Frontend Functionality And UI Usage

### What the frontend does

- Provides an interactive visual interface for creating and editing looping chord progressions.
- Plays audio in-app via Web Audio.
- Supports MIDI output routing when enabled and available.
- Saves session state and user settings locally.

### How to use the interface

- A new workspace starts empty. Tap **Add C** (or the current key's starting chord), or choose a different first chord in **The progression**. Existing work is restored on return.
- Tap **+** inside a graph node to copy its chord and settings into a new step immediately after it; tap **×** to remove that node. Select the new step and choose a different chord or family to change it. The graph toolbar provides keyboard-accessible copy and remove buttons for the selected chord.
- Tap a step or graph node to select it. In **Change** mode, the picker replaces that step rather than adding one. Use **Edit selected chord** for duration, mute, and sound overrides; custom notes and loop-start controls are under **Advanced**. On mobile, details open as a bottom sheet.
- Expand **Chord notes** to see the selected chord on a piano, as a full guitar shape, or as a three-note guitar shape. The panel follows the playing chord in the selected loop during playback, and returns to the selected chord when paused. Piano offers an octave, a compact voicing, and voice leading relative to the preceding chord in that loop; the latter two are suggestions and do not change playback. These voicing views show at least 12 tones, expanding as needed to include all notes. Piano highlights the root, and piano and guitar list chord degrees below the notes; custom chords have no assigned root or degrees. Use **Previous** and **Next** to browse full guitar shapes, including barre chords. Triads use three adjacent strings and offer buttons for inversions and available lowest-note string/fret positions; omitted chord notes are labelled. Guitar diagrams use standard tuning and may differ from the playback voicing. Both **Progression** and **Chord notes** can be collapsed, and their open/closed state is remembered on the device.
- Graph nodes start collapsed. Two-chord loops show curved arrows in opposite directions to distinguish the transitions. Tap the selected node again to open its radial chord groups, then tap a group to reveal its chords in a wide fan (up to 240 degrees) centered on that group. Choosing a chord replaces that node's chord. Tap the node again or tap empty graph space to collapse the picker without losing your selection. On narrow screens the expanded picker gets more space; scroll down to reach the editor or close the picker to restore the usual layout.
- Press **Play** or the spacebar to start or pause the loop. An amber triangle marks playing chords independently of your selected edit step. Selected steps have a check mark and selected graph nodes have a double outline, so these states do not depend on colour alone. Open **Sound** for effects and instrument settings; playback continues while you edit.
- Open the app-menu icon beside the name to choose a chord style, enable or disable **Always Play Chords**, debug options, and concise help. Original retains the original palette and sound; Pop / Rock, Jazz, and Minor / Modal offer starting points rather than genre rules. Switching styles only changes the choices shown in both pickers: it does not rewrite existing chords or change their sound, including during playback or after reload. Roman numerals are relative to the central tone; changing it transposes existing catalog chords without replacing their saved identities. New selections retain their catalog identities in saved loops, while older loops keep the original playback.
- In **Sound**, choose global effects and a bass pattern; chord-specific overrides still apply. The global bass button silences all bass, including overrides. Turn on the metronome during playback and choose a click or synthesized backbeat, four-on-the-floor, half-time, funk, or Latin-inspired drums. Quarter- or eighth-note spacing controls the click or hi-hat; drum patterns adapt to the time signature. BPM counts quarter notes.
- Open **Loop actions → Add parallel loop**, then choose its first chord. **Cancel** or Escape leaves the loop unchanged. Parallel loops have separate progression rows and play simultaneously. **Clear workspace** removes all chords and parallel loops after confirmation, with an option to save first; saved loops and sound settings remain untouched. In the empty workspace, choose a first chord to start again.
- Open **Loop actions → Share chord sheet** to preview all loops with tempo, time signature, chord durations, and piano and guitar diagrams. Choose **Print / Save as PDF** and use your browser or device's print dialog to save or share the sheet. Diagrams are suggestions and may differ from playback.
- Drag a node to move it, drag empty graph space to pan, and pinch or scroll over the graph to zoom. **Fit loop** centers and scales the whole graph. Automatic framing and scroll zoom ease smoothly; pinch and drag follow your gestures. Nodes gently float without changing their saved positions, and a brief highlight follows each playback transition. Reduced-motion preferences make viewport changes immediate and disable floating, animated glow, and transition highlights.
- Open **Keyboard controls** on the graph, including in full view, to select named nodes and access the radial picker's groups and chords without a pointer. With focus inside that disclosure, use **[ / ]** for the previous / next node across loops, arrow keys to pan, **F** to fit, and **+ / −** to zoom. In **Edit** mode, use **C** to copy, **Delete** or **Backspace** to remove, **Shift + arrows** to move the selected node, **O** to open or close the picker, and **D** for chord details. Choose a group and chord with Tab and Enter or Space; **Escape** closes the picker. Node buttons announce selection, loop head, and playing state. In **Play chords** mode, selecting a graph node auditions it and shows its notes without changing the progression. Shortcuts do not run in text fields or selects.
- Copying a node avoids existing nodes and connections where possible. If a loop becomes too crowded to insert another node cleanly, it is spread out automatically; undo restores its previous arrangement. Dragging can move nodes across connections; nearby nodes separate and the layout relaxes after release instead of locking at an obstruction.
- The view icon beside **Fit loop** cycles from full view (the default, with the editor hidden) to loop-only view (also hides the header and footer) to the editor view. Loop-only view keeps playback and sound controls on the graph. Escape exits full or loop-only view and collapses the radial picker. Select a node and use the plus icon beside **Sound** to copy it, or the trash icon to remove it immediately. Removing the sole node of a parallel loop removes that loop; removing the last chord leaves an empty workspace. Use **Undo** and **Redo** in the graph controls to reverse or repeat graph edits, key changes, and tempo changes. History lasts for the current session and resets when loading a loop or clearing the workspace.
- Open **Loops** to save or load progressions. They are stored locally on the device.
- Use the **Key & tempo** pill to transpose the central tone using the selector or arrows, and set BPM with the slider, step buttons, or direct entry. Rhythm / timing contains time signature, beats per chord, and sliders with precise values for swing, humanize, accent strength, and layer width.
- Use the pencil / notes icon in the graph toolbar to switch between **Edit** and **Play chords**. Play chords pauses the loop and lets you select and audition nodes to see their notes; graph editing controls stay visible but disabled. Switch back to Edit to restore the previous edit selection and resume editing or start playback. The mode resets to Edit when the app is reloaded.
- Open the header **MIDI** button to enable and configure MIDI output. MIDI availability depends on the device and browser; after reloading, use **Reconnect MIDI** to restore the connection.
- In the browser, Back closes an open dialog before navigating away; Forward reopens it when its contents are still available.

