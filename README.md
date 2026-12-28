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

In Voicing, the chord and bass dials independently shift by octaves or
set a chromatic starting note. Starting-note chord voicing arranges distinct
pitch classes within one octave at or above the pointer, including custom MIDI
chords; bass patterns retain their root and rhythm. Compact piano shows the
chord pitches used for playback. Voicings are saved with loops; octave shifts
are limited when necessary to stay within the MIDI range.

Sound also offers Block chords or an ascending arpeggio for loop playback.
Arpeggios use the current chord voicing and spread its notes across the chord's
loop duration; manual chord previews remain block chords.

Loops, bass, and drums/metronome share one playback clock and swing grid.
Loops added during playback join on the next beat instead of starting between
beats. Toggling bass or rhythm keeps the transport running, so re-enabled parts
resume at the current beat/bar position. Sub-beat chords follow the same swing
as the other parts; deliberate humanization still adds small timing variations.
Playback schedules audio approximately 150 ms ahead to tolerate brief UI
delays, so starting playback and applying live edits to unscheduled notes may
take a moment.

On pull requests and pushes to `main`, `.github/workflows/contracts.yml`
continues to check contract fixtures. `.github/workflows/ci.yml` runs Rust
workspace tests and, in a separate job, frontend Node and browser tests,
typechecking, and a production build. Android CI builds unsigned APK/AAB
artifacts for validation. `.github/workflows/android-release.yml` publishes a
signed APK to a GitHub Release when a matching `vX.Y.Z` tag is pushed.

### Frontend module boundaries

The entry point in `frontend/src/main.ts` composes application state, playback,
event handlers and remaining application flows. Shared state types live in
`app-state.ts`; `persistence.ts` validates storage. `chord-catalog.ts` owns
chord identity and key transposition, `chord-playback.ts` resolves playback
notes, and `loop-graph.ts` owns graph transitions. Graph geometry, scene hit
testing and placement are in `graph-geometry.ts`, `graph-scene.ts`,
`graph-edges.ts`, `graph-placement.ts`, and `graph-forces.ts`.

`synth-audio.ts` and `metronome-audio.ts` render audio; `playback-controller.ts`,
`playback-step.ts`, `node-playback.ts` and `metronome-clock.ts` handle playback
and scheduling. `midi-controller.ts` manages MIDI device lifecycle and sends.
`saved-loop-model.ts` handles saved-loop identity and snapshots, while
`saved-loop-controller.ts` owns saved-loop flows and panel bindings.
`modal-history.ts` manages browser history for dialogs.

Workspace, panel, chord-sheet and diagram markup live in the corresponding
rendering and panel modules; `canvas-rendering.ts` draws the graph using Canvas
2D, the sole supported renderer. The canvas retains the historical
`.webgl-stage` CSS class. `node-timing-controller.ts`, `settings-panel-bindings.ts`,
`graph-selection.ts` and `graph-editor.ts` coordinate graph operations;
`graph-keyboard.ts`, `canvas-interactions.ts` and `debug-footer.ts` own their
respective interactions. `live-ui.ts` patches open panels without replacing
focused controls. `render-lifecycle.ts` manages focus, scroll and modal keyboard
behavior, while `stage-lifecycle.ts` observes the current canvas for resizing
and wakes rendering on mount or resize. The entry point coordinates
frame scheduling and Canvas 2D drawing.
Extracted modules do not import `main.ts`, and the frontend dependency test
checks for cycles.

### Frontend and Rust/WASM ownership

The browser and Android app currently run the frontend TypeScript engine:
`chord-catalog.ts` owns its catalog identities and key transposition,
`chord-playback.ts` resolves its notes for audio/MIDI, and `loop-graph.ts`
owns the editable, persisted graph. The app does not import or call `ss_wasm`.

`ss_core` is a reusable Rust library used by Rust tools and the WASM bridge.
`ss_wasm` exposes the versioned v1 DTO and operations as a reusable
JavaScript/WASM API; it is not the browser app's engine or a replacement for
the frontend modules. Its catalog and chord inputs use the Rust schema.

Keep genuinely shared outcomes semantically equivalent: given equivalent
voicing data, both implementations must preserve the same ordered MIDI notes
(including inversions). Basic insertion and removal in a single loop must
preserve the same edge/order meaning. The representations are not equivalent:
frontend interval values are one-based semitone offsets, while Rust interval
values are one-based major-scale degrees; the same number can therefore mean a
different pitch. The frontend graph also supports multiple heads and editor
state, while Rust's graph API models a single cycle. Do not equate their DTOs,
serialization, selection behavior, root/transposition rules, or full feature
sets.

The two legacy catalog formats are unversioned. Do not pass one to the other
or change persisted interpretation in place; any future format conversion
requires an explicit versioned migration. Shared fixtures cover only a
matching voicing outcome and the interval-number distinction, not parallel
copies of each engine's implementation details.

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

### Publishing a GitHub Android release

Create and back up a private Android release keystore, then configure these
repository Actions secrets under **Settings → Secrets and variables → Actions**:

- `ANDROID_SIGNING_KEYSTORE_BASE64`: base64-encoded keystore file
- `ANDROID_SIGNING_STORE_PASSWORD`: keystore password
- `ANDROID_SIGNING_KEY_ALIAS`: signing key alias
- `ANDROID_SIGNING_KEY_PASSWORD`: signing key password

For example, create a JKS keystore (keytool prompts for its passwords), then
base64-encode it for the first secret:

```bash
keytool -genkeypair -v -keystore "$HOME/sonic-saucepan-release.jks" -alias sonic-saucepan -keyalg RSA -keysize 2048 -validity 10000
base64 < "$HOME/sonic-saucepan-release.jks" | tr -d '\n'
```

Never commit the keystore or put its passwords in the repository. The same
keystore must be kept securely for future app updates. Before each release,
update `versionName` and increment `versionCode` in
`frontend/android/app/build.gradle`. Push a matching version tag, for example
`v1.0.8`; the workflow builds a signed APK and creates or updates that GitHub
Release with the APK attached.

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
automatically resume. While a loop plays, supported browsers are asked to keep
the screen awake; browser or device restrictions may prevent this. The app
does not provide background audio service or select audio output devices.
Audio/MIDI errors appear as actionable status in the header (including full
view) and MIDI failures leave local audio available.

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

Recovered graphs contain disjoint cycles: each node has a matching nonnegative safe-integer ID below `Number.MAX_SAFE_INTEGER`, one existing successor and predecessor, and belongs to exactly one cycle with one valid head. The first head is `headId`; selection names an existing node. Empty graphs use `-1` for head and selection and have no heads. Disconnected cycles receive heads, and broken links are reconnected through recoverable nodes or closed into cycles. Duplicate or invalid heads and invalid selections are repaired. The next node ID is unused; a missing or invalid ID normally defaults above existing IDs, and allocation wraps safely at the numeric limit. A graph with no recoverable nodes (unless originally empty), or with ambiguous overlapping intact links, is rejected rather than inventing a progression. Recovery is reported without changing the storage format.

## Frontend Functionality And UI Usage

### What the frontend does

- Provides an interactive visual interface for creating and editing looping chord progressions.
- Plays audio in-app via Web Audio.
- Supports MIDI output routing when enabled and available.
- Saves session state and user settings locally.

### How to use the interface

- A new workspace starts empty. Tap **Add C** (or the current key's starting chord), or choose a different first chord in **The progression**. Existing work is restored on return.
- Tap **+** inside a graph node to copy its chord and settings into a new step immediately after it; tap **×** to remove that node. The **+** at the end of a progression row adds a copy of that loop's last chord. Select a different chord or family to change the new step. The graph toolbar provides keyboard-accessible copy and remove buttons for the selected chord.
- Tap a step or graph node to select it. In **Change** mode, the picker replaces that step rather than adding one. Use **Edit selected chord** for duration, mute, and sound overrides; custom notes and loop-start controls are under **Advanced**. On mobile, details open as a bottom sheet.
- Expand **Chord notes** to see the selected chord on a piano, as a full guitar shape, or as a three-note guitar shape. The panel follows the playing chord in the selected loop during playback, and returns to the selected chord when paused. Piano's octave view shows pitch classes, Compact shows the current global playback voicing, and Voice leading suggests notes relative to the preceding chord's original notes in that loop without changing playback. Already scheduled or sounding notes can differ from current settings. Use the **Voicing** control in the playback bar to change global chord and bass playback settings. The voicing views show at least 12 tones, expanding as needed to include all notes. Piano highlights the root, and piano and guitar list chord degrees below the notes; custom chords have no assigned root or degrees. Use **Previous** and **Next** to browse suggested full guitar shapes, including barre chords. Triads use three adjacent strings and offer buttons for inversions and available lowest-note string/fret positions; omitted chord notes are labelled. Guitar diagrams use standard tuning; changing a diagram does not change playback. Select a key or fret to audition its note. Both **Progression** and **Chord notes** can be collapsed, and their open/closed state is remembered on the device.
- Graph nodes start collapsed. Two-chord loops show curved arrows in opposite directions to distinguish the transitions. Tap the selected node again to open its radial chord groups, then tap a group to reveal its chords in a wide fan (up to 240 degrees) centered on that group. Choosing a chord replaces that node's chord. Tap the node again or tap empty graph space to collapse the picker without losing your selection. On narrow screens the expanded picker gets more space; scroll down to reach the editor or close the picker to restore the usual layout.
- Press **Play** or the spacebar to start or pause the loop. An amber triangle marks playing chords independently of your selected edit step. Selected steps have a check mark and selected graph nodes have a double outline, so these states do not depend on colour alone. The graph toolbar and playback bar have shortcuts for **Voicing**, **Filters**, **Sound**, **Effects**, and **Equalizer**. Playback continues while these dialogs are open.
- Open the app-menu icon beside the name to choose a chord style, enable or disable **Always Play Chords**, debug options, and concise help. **Show help and hints** reveals optional explanations in menus and dialogs; they are hidden by default and the preference is remembered on the device. If a saved style is unavailable, use **Choose chord style** in the warning to select another; existing chords are preserved. Original retains the original palette and sound; Pop / Rock, Jazz, and Minor / Modal offer starting points rather than genre rules. Switching styles only changes the choices shown in both pickers: it does not rewrite existing chords or change their sound, including during playback or after reload. Roman numerals are relative to the central tone; changing it transposes existing catalog chords without replacing their saved identities. New selections retain their catalog identities in saved loops, while older loops keep the original playback.
- **Always Play Chords** previews picker choices over a playing loop when enabled; when disabled, picker choices are silent during playback but still preview while stopped. Loop playback is unaffected. The app menu also groups the optional debug console under **Diagnostics**. **Reset All** under **App data** removes saved loops, the workspace and tab backup, view and panel choices, and preferences on this device after confirmation; choose Cancel to keep them.
- In **Sound**, adjust chord sound and playback, bass, and rhythm. In **Effects**, enable Chorus or Delay and expand their settings to adjust them. Both can run together in that order, starting with the next unscheduled chord; chord-specific effect overrides replace the global rack. **Equalizer** adjusts low (200 Hz), mid (1 kHz), and high (4 kHz) chord frequencies from −12 to +12 dB, live, including effect tails. Equalizer settings are saved with the workspace and saved loops. The separate **Filters** performance surface offers low-pass, high-pass, band-pass and notch filters that can be used together. Hold and slide a pad, or hold Space or Enter on it; use the frequency and resonance sliders with arrow keys. Latch keeps a filter on until unchecked or released, including when its section is collapsed. Release all filters explicitly, or close Filters: closing it, opening a modal, leaving the app or losing window focus releases all filters and latches. Filters are not saved. Effects, equalizer and filters process chord audio, not bass, the metronome, or external MIDI instruments. The bass button silences all bass, including overrides; choosing the global pattern Off silences only chords without a bass override. Disabled bass and metronome settings are retained. The metronome changes on its next tick and plays with the loop; choose a click or synthesized backbeat, four-on-the-floor, half-time, funk, or Latin-inspired drums. Quarter- or eighth-note spacing controls the click or hi-hat; drum patterns adapt to the time signature. BPM counts quarter notes.
- **Reset equalizer** and **Release all filters** are at the top of their dialogs and remain available while scrolling.
- Open **Loop actions → Add parallel loop**, then choose its first chord. **Cancel** or Escape leaves the loop unchanged. Parallel loops have separate progression rows and play simultaneously. **Clear workspace** removes all chords and parallel loops after confirmation, with an option to save first; saved loops and sound settings remain untouched. In the empty workspace, choose a first chord to start again.
- Open **Loop actions → Share chord sheet** to preview a printable reference for all loops with tempo, time signature, chord durations, and piano and guitar diagrams. Choose **Print / Save as PDF** and use your browser or device's print dialog to save or share the sheet. Piano shows pitch classes and guitar shows suggested standard-tuning shapes, not a record of the playback voicing.
- Drag a node to move it, drag empty graph space to pan, and pinch or scroll over the graph to zoom. **Fit loop** centers and scales the whole graph. Automatic framing and scroll zoom ease smoothly; pinch and drag follow your gestures. Nodes gently float without changing their saved positions, and a brief highlight follows each playback transition. Reduced-motion preferences make viewport changes immediate and disable floating, animated glow, and transition highlights.
- The graph toolbar uses icons with tooltips. Use **Show graph help** to toggle the explanatory text; on mobile it also reveals the collapsed **Keyboard controls** disclosure. The disclosure remains keyboard-accessible when visually hidden. Use the controls to select named nodes and access the radial picker's groups and chords without a pointer. With focus inside the disclosure, use **[ / ]** for the previous / next node across loops, arrow keys to pan, **F** to fit, and **+ / −** to zoom. In **Edit** mode, use **C** to copy, **Delete** or **Backspace** to remove, **Shift + arrows** to move the selected node, **O** to open or close the picker, and **D** for chord details. Choose a group and chord with Tab and Enter or Space; **Escape** closes the picker. Node buttons announce selection, loop head, and playing state. In **Play chords** mode, selecting a graph node auditions it and shows its notes without changing the progression. Shortcuts do not run in text fields or selects.
- Copying a node avoids existing nodes and connections where possible. If a loop becomes too crowded to insert another node cleanly, it is spread out automatically; undo restores its previous arrangement. Dragging can move nodes across connections; nearby nodes separate and the layout relaxes after release instead of locking at an obstruction.
- The view icon cycles from graph view (the default, with the editor hidden) to loop-only view (also hides the header and footer) to the editor view. **Open loop editor** returns directly to the editor from either graph view. Loop-only view keeps playback and sound controls available. Escape exits graph or loop-only view and collapses the radial picker. Select a node and use **Copy** to copy it, or **Remove** to remove it immediately. Removing the sole node of a parallel loop removes that loop; removing the last chord leaves an empty workspace. Use **Undo** and **Redo** in the graph controls to reverse or repeat graph edits, key changes, and tempo changes. History lasts for the current session and resets when loading a loop or clearing the workspace.
- Open **Loops** to save the workspace as a new loop, save changes to its current saved loop (with confirmation), or save a separate copy under a unique name. Saved loops include chords, layout, tempo, sound, effects, voicing, metronome and MIDI settings. Loading a loop or choosing **New loop** replaces the workspace; unsaved changes can be saved, discarded or kept by cancelling. Clearing the workspace does not delete saved loops. Loops are stored locally on the device. If existing loop data cannot be fully read, saving is blocked to protect it; restore or repair the data and reload.
- Use the **Key & tempo** pill to transpose the central tone using the selector or arrows, and set BPM with the slider, step buttons, or direct entry. Custom notes transpose only when enabled in chord details. Rhythm / timing shows the time signature, default chord duration and overrides, metronome controls, and precise swing, humanize, accent and layer-width values. Its chord-details and Sound links open the existing controls; playback continues while editing.
- Use **Edit mode → Play chords** in the graph toolbar to switch between **Edit** and **Play chords**. Play chords lets you play graph nodes over the loop and see their notes; loop playback can be started or paused in either mode. Graph editing controls stay visible but disabled, while the progression editor can still change chords. Switch back to Edit to restore the previous edit selection. The mode resets to Edit when the app is reloaded.
- Open the header **MIDI** button to enable and configure MIDI output. MIDI availability depends on the device and browser; after reloading, use **Reconnect MIDI** to restore the connection.
- In the browser, Back closes an open dialog before navigating away; Forward reopens it when its contents are still available.

