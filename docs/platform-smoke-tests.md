# Platform smoke-test matrix

## Support decision and runtime policy

- **Web:** Web Audio in a current browser. Web MIDI is optional and requires a
  MIDI-capable browser, HTTPS/localhost, and user permission. Unsupported or
  denied MIDI must not prevent local audio. Test desktop and mobile layouts.
- **Android native:** the checked-in Capacitor project, API 24+; native MIDI
  uses `android.media.midi`, not Web MIDI permissions. Hardware MIDI support
  and connected outputs are optional. Debug and release must both be tested.
- **iOS native: unsupported.** No `frontend/ios` Xcode/Capacitor project or
  `@capacitor/ios` dependency exists. No native iOS build/deployment claim is
  permitted. Safari Web Audio testing alone does not change this decision.
- **Foreground only:** backgrounding stops loop/metronome/bass scheduling,
  suspends Web Audio, and sends MIDI CC123 (All Notes Off) on configured
  channels. Foregrounding never automatically restarts. Tap Play to restart
  from the loop heads; edits remain saved. No background service is provided.
- **Screen wake:** while a loop plays, the web app requests a screen wake lock
  when the browser supports it; pausing or backgrounding releases it. Browser
  support, permissions, battery settings and the OS can prevent or release the
  lock. There is no automatic unlock or native keep-screen-on guarantee.
- **Audio routing:** the browser/OS chooses speaker, wired/USB or Bluetooth
  output. No in-app output selector or audio-focus service is implemented.
  Routing changes may interrupt Web Audio; if its state becomes non-running,
  playback pauses with recovery status. Silent/muted hardware cannot always
  be detected: inspect system media volume and routing.

## Setup and recording

Use a disposable browser profile and an emulator or test device. Do not clear
an existing user's app data. Build web assets from the tested revision before
each native installation. Record revision, date, OS/API, browser/WebView
version, build variant, signing identity category (not credentials), MIDI
instrument/transport, audio route, result, and evidence for each row.

Results are **PASS / FAIL / BLOCKED / NOT RUN / N/A**, never inferred from a
successful build. BLOCKED needs a reason and an owner/retest condition.
Emulators without MIDI/audio peripherals cannot establish audible playback,
USB/Bluetooth interoperability, or timing quality.

For each supported target, create a two-chord loop, enable bass and metronome,
and use distinct MIDI channels (progression 1, drums 10, bass 2). Start at
moderate volume. Run normal playback for two minutes; repeat lifecycle
transitions three times. Keep Debug Footer off when testing visible errors.

## Matrix

W = desktop/mobile web; D/R = Android debug/release. Run every applicable row
on **both** Android variants; do not substitute debug for release.

| ID | Targets | Action | Pass criterion / recovery | Evidence |
| --- | --- | --- | --- | --- |
| A1 | W, D/R | Fresh load without interaction, then add a chord and tap Play; pause/restart, change tempo, enable bass/metronome. | No unsolicited audio on load; user activation starts local playback. Chord/beat indicators and audio continue for two minutes without duplicate scheduling. Pause stops future notes (short synth release tails are normal). | Listening + indicators; browser tests verify oscillator scheduling, not sound. |
| A3 | W, D/R | With MIDI disabled, play a multi-chord loop with bass. Open Voicing, change chord and bass independently while playing, and use Pause without closing the panel. Repeat with an arpeggio and a parallel loop. | Listen for changes at subsequent chord boundaries and bass pattern notes, with no restart or position reset; already scheduled arpeggio notes and sounding notes are unchanged. Loop and transport remain visible and operable. Save and reload the loop to verify values. | Physical listening; record audio route, device and result separately from MIDI. |
| A2 | W, D/R | Deny/block audio activation or simulate missing Web Audio; interrupt/suspend the context during playback. | No false playing state. Visible header status includes the error and instructions to return, check output/volume and tap Play; reload if the context is closed. Error is visible in full view and not just the console. | Screenshot/status text; automated missing API and resume rejection. |
| M1 | W | In a MIDI-capable browser on HTTPS/localhost, explicitly opt in with the MIDI toggle or Connect / refresh outputs; accept permission, choose an output, play chord/bass/drums. Reload and explicitly reconnect. | Correct output/channels and note-on/off at the instrument; local audio still works. Opening the panel or reloading does not request permission or claim a live connection. | MIDI monitor + listening; browser version/permission state. |
| M4 | W, D/R | Connect a real MIDI output and monitor its chord and bass channels. During a playing loop change both Voicing values; repeat with an arpeggio, parallel loops and extreme octave shifts. | Observe new note-on pitches at subsequent chord boundaries and bass pattern notes without a restart; already scheduled notes remain unchanged. The panel reports when MIDI range limits constrain a scheduled shift. | Physical instrument or MIDI monitor, port/transport and observed note-on values; simulated MIDI is not a substitute. |
| M2 | W | Deny MIDI permission; use browser without Web MIDI or a non-secure origin; opt in with no outputs. | The MIDI dialog distinguishes denied, unavailable, and no outputs; keeps actionable recovery and local-audio guidance visible. A denial does not trigger another permission request until the user acts; only incompatible options use the no-options fallback. | Automated API simulations plus a real browser permission check. |
| M3 | W, D/R | Disconnect selected MIDI output during playback; reconnect, then use Connect / refresh outputs in the MIDI dialog. Force send/listener/discovery errors where possible. | No unhandled rejection or console-only failure; the dialog keeps disconnected/error guidance and the selected output understandable. Refresh recovers; local playback remains available. Note-off/CC123 reaches an available instrument; assess stuck notes after unplug separately. | Dialog state + MIDI monitor; automated API simulation for state transitions, physical output check separately. |
| N1 | D/R | Enable MIDI on device without MIDI feature or with no attached output. | Native bridge is registered; unsupported/no-output is actionable, not a Web MIDI permission prompt. Local audio remains usable. | Android UI status; native `isSupported`/`listOutputs` results in debug. |
| N2 | D/R | **Manual physical-device check:** attach USB MIDI via OTG (and virtual MIDI app if available); opt in, select output, play, detach/reattach, then refresh. | Native output discovery and hotplug work; chord, drums, bass use configured channels. No stuck notes after pause/background. If no output is initially present, attach then explicitly reconnect. | Physical-device MIDI monitor; emulator or simulation alone is insufficient. |
| L1 | W, D/R | Play, switch tab / press Home or open another Android activity for 30 seconds, return. | Scheduling stops and audio suspends; MIDI CC123 sent when connected. Visible “Playback paused in background” status; no automatic restart or catch-up burst. Tap Play restores playback from loop heads once. | MIDI/audio observation + status; web visibility test and native Home test. |
| L2 | D/R | Rotate five times; background/foreground three times; Back out and relaunch. Force-stop **only the test app**, then relaunch. | No crash/duplicate scheduler/listener; saved graph/settings retained. Recreated process starts paused; reconnect MIDI explicitly. Back/relaunch does not promise an in-memory cursor. | UI, filtered logcat, saved graph. |
| L3 | D/R | On disposable Android devices with backup enabled, save a named loop, perform a cloud backup/restore and a device-to-device transfer separately, then open the restored app. | Neither transfer restores the saved loop or settings. Existing backups made by older app versions are not deleted by this change. | Record OS/device, backup and transfer method, and restored app state; do not use personal data. |
| S1 | W, D/R | On an isolated test device set a 30-second screen timeout; leave playback untouched for 45 seconds, pause and wait again, then manually lock/unlock during playback. Restore timeout afterward. | In a browser supporting and granting screen wake lock, the display stays awake during foreground playback and may sleep after pause. Unsupported or denied locks do not prevent playback. If OS locks/hides the app, playback pauses; unlock does not auto-resume. Native WebView behavior and OS overrides are not guaranteed. | OS display state + audio/MIDI/status; record timeout, browser support and device settings. |
| R1 | W, D/R | Play through speaker, then wired/USB headphones; connect/disconnect while playing. Adjust system media volume. | Output follows OS route; no duplicate/unexpected playback. If context is interrupted, actionable status and explicit Play recovery. No in-app route-selection claim. | Physical listening; route/volume recorded. |
| R2 | W, D/R | Pair Bluetooth audio, switch speaker/Bluetooth, disconnect; receive an interruption/call on a test device. | Follow OS focus/routing rules. Non-running audio context pauses with recovery status; no automatic background playback. Record Bluetooth latency rather than claiming low latency. | Physical listening and context/status; emulator insufficient. |
| B1 | W | Run typecheck and production build, serve the built `dist`, repeat A1/M2/L1. | No TypeScript/bundler/import failures; production assets load (not just Vite dev). | Build log + production smoke. |
| B2 | D/R | Sync and build debug APK, release APK and release AAB; install each APK and launch offline. | Java/SDK/resources/plugin registration compile; packaged local assets render. Both installed variants launch. Unsigned release compilation alone is **build-only**, not deployability. | Build log + installation/launch evidence. |
| B3 | W, D/R | Load assets, disable network, then add a chord and play. For web, also serve production assets under a nested path. | No external font or other network dependency for the loaded workspace; playback schedules and edits persist locally. Relative assets load under the nested path and in Capacitor. Web offline reload is not guaranteed. | Production browser tests plus offline device run; audible output requires listening. |
| G1 | W, D/R | Leave a settled graph idle, then edit/drag a node, pan/zoom, resize, and start/stop playback. Repeat with reduced motion, including enabling it during a pulse. | Idle graph schedules no further animation frames. Edits, gestures, resize and playback indicators wake rendering; forces, viewport motion, pulses and edge transitions finish before it sleeps again. Reduced motion suppresses forces/pulses/edge motion and applies viewport changes immediately. Decorative node float advances only on demanded frames, not as an idle animation. | Deterministic fake-frame unit tests cover scheduling; browser/device observation verifies actual gestures and rendering. |
| AX1 | W | Using only Tab, Shift+Tab, Enter, Escape, and the graph keyboard controls, create a first chord and start/stop its loop. Open a dialog from the keyboard. | The task completes without pointer input; keyboard focus is visibly outlined and follows the expected order. The dialog has an accessible name, traps focus, closes with Escape, and returns focus to its trigger. | Playwright desktop/mobile Chromium. |
| AX2 | W | Trigger an unsupported-MIDI status and change the browser preference to reduced motion at runtime. | The updated status is exposed with `role="status"` (polite live announcement); app transitions are removed under reduced motion. | Playwright checks browser semantics and computed styles; status uses a controlled Web MIDI simulation. |

### Accessibility manual checklist

Run on current stable desktop Chrome with NVDA on Windows (required); also
run Chrome with TalkBack on Android when validating the Android target. Repeat
in every other browser version the release supports. Record browser, OS,
screen-reader/version, revision, date, and results. Start with a fresh app
session and at least two chords in the loop. For the long-device-name check,
connect a MIDI output with a long reported name if available; do not substitute
a mock for the manual run.

| Check | Setup and action | Expected spoken and visible result |
| --- | --- | --- |
| Keyboard-only path | Starting with an empty loop, use Tab/Shift+Tab and Enter to add a chord and reach Play/Pause. Open **Keyboard controls** and try `[ / ]` to cycle nodes, `C` to copy, Delete/Backspace to remove, arrows to pan, Shift+arrows to move a node, `F` to fit, `+ / −` to zoom, `O` to open the picker, and `D` to open chord details. | Complete the task without pointer input. Focus is visibly outlined and never lost. The open disclosure explains the keys; node, group, and chord choices can be reached and activated with the keyboard. |
| Graph and picker comprehension | With NVDA active, navigate to the canvas, then open its **Keyboard controls** disclosure. Move through **Graph nodes**, open the picker, choose a **Chord groups** button, then choose a chord. | Canvas is identified as the chord graph and directs the user to keyboard controls. Node buttons speak loop and step, chord name, loop-head/muted information when applicable, and selected state (`pressed`). Picker groups and chord choices have group names; choices expose their chord names and pressed/selected state. The chosen chord is visibly reflected on the node/step and in the current selection. |
| Long names and playback state | Use the longest chord name available in the active catalog (or a saved loop containing one). If a MIDI output with a long name is available, open MIDI settings and navigate to its port option. Start the loop, then select a different node while playback continues. | Full chord and device names remain understandable when spoken and are available without relying on clipped visual text. Selection and play position remain distinct: the selected node/step is marked selected/pressed; the currently playing step has a separate visible playing indicator and its node name announces “playing.” No node is announced as playing solely because it is selected. |
| Status announcements | Keep **Keyboard controls** open; select a node and open/close the picker. If the test browser/device has no usable MIDI output, enable MIDI and observe the resulting status. | A concise status such as the selected chord, picker prompt, or actionable MIDI/no-output message is visibly updated and spoken once as a status, not mistaken for a control. MIDI failure explains that local audio remains available; do not require a MIDI announcement when the feature is unavailable to test. |
| Modal focus and restoration | Open **App menu** from its trigger, Tab and Shift+Tab to traverse the dialog, then Escape. Repeat with **Chord details** opened from a selected graph node using `D`; close with Escape or its close button. | Screen reader announces each dialog's name and dialog role. Opening places focus inside; Tab and Shift+Tab stay within the modal, with visible focus. Closing hides it and restores focus to the opening control (including the graph node for chord details). |
| Reduced motion | Enable the OS reduced-motion preference before launch, exercise the graph and open/close a dialog, then toggle the preference while the app remains open and repeat. | Decorative transitions, node/edge motion, and animated viewport movement are suppressed or immediate under reduced motion. Controls, selection, picker, and playback remain operable; playback state is not described as proof that sound is audible. |

Mark each check **PASS / FAIL / BLOCKED / NOT RUN**. PASS requires every
applicable expectation in that row, in the actual app with the named assistive
technology. FAIL requires a repeatable defect and evidence (steps, spoken
output/observation, browser/OS versions). BLOCKED requires the missing
prerequisite, an owner, and a retest condition; unavailable screen-reader
access or a needed MIDI device blocks that check and is not a PASS. Record
NOT RUN separately rather than implying success.

Known limitations: the animated graph canvas does not expose each drawn node
as an individual semantic object; use the **Keyboard controls** disclosure's
HTML node and picker buttons for the accessible graph interaction. Browser and
screen-reader speech varies by version and settings, and device names depend
on connected hardware. The Playwright checks verify selected DOM semantics,
keyboard behavior, and CSS in Chromium; they do not validate actual speech or
the whole user experience. Automated or manual spot checks alone do not
establish WCAG conformance.

### Audit record: 2026-12-28

Revision: `2d22631` with the current uncommitted changes. Automated checks
use desktop/mobile Chromium and simulated MIDI/storage failures; CSS zoom is
not a substitute for browser zoom or a mobile keyboard. The keyboard and
layout regressions cover selected journeys and controls, not every surface,
contrast combination, safe-area inset, or assistive-technology announcement.

| Manual check | Result | Owner and retest condition |
| --- | --- | --- |
| VoiceOver journey | BLOCKED: not run in this environment. | Release tester: run the full create, edit, play, voice, save and recovery journey with VoiceOver on a supported device. |
| TalkBack journey | BLOCKED: not run in this environment. | Android tester: repeat the journey with TalkBack on a physical Android device. |
| Actual touch, safe areas and keyboard | BLOCKED: no physical-device interaction performed. | Device tester: check portrait, landscape, cutouts, scrolling and keyboard occlusion on iOS web and Android. |
| Audible audio | BLOCKED: no listening performed. | Audio tester: listen to chord, bass and metronome playback on device routes. |
| Physical MIDI | BLOCKED: no instrument or MIDI monitor tested. | MIDI tester: exercise connection, voicing, disconnection and recovery with a physical output. |

### Physical-device-only checks

Automated AudioContext, oscillator-scheduling, Web MIDI, and visibility tests
are simulations; they do not prove sound, routing, peripheral interoperability,
or native lifecycle behavior. Keep these separate and mark unavailable
hardware **BLOCKED** with an owner/retest condition:

- **Audible output (A1):** listen on the device speaker and a wired/USB route;
  verify the chord, bass, and metronome are audible at safe volume.
- **Audio interruption (R2):** trigger a real OS interruption during playback;
  verify the app pauses/reports recovery and requires explicit restart.
- **Bluetooth routing (R2):** connect, switch, and disconnect a physical
  Bluetooth audio route during playback; verify route changes and latency.
- **Android lifecycle (L1/L2):** use Home/return, rotate, and relaunch on an
  Android device; confirm pause, no automatic restart, and retained edits.
- **USB MIDI (N2):** attach/detach a physical USB MIDI transport and verify
  port discovery, configured channels, note-off, and recovery on an instrument
  or MIDI monitor. This is manual hardware validation; mocked Web MIDI or
  native bridge tests must not be reported as USB-device verification.

## Automated gates

From `frontend` (Node 22 in CI):

```bash
npm ci
npm test
npx playwright install chromium
npm run test:e2e
npm run check:build
npm run test:e2e:production
```

`tests/e2e/platform-smoke.spec.mjs` exercises missing Web Audio, rejected
activation, MIDI unsupported/denied/no-output, options fallback, send errors,
reconnect, visible full-view status and background/foreground behavior in
desktop/mobile Chromium. Every mocked AudioContext or Web MIDI case is named
`SIMULATION:` in the test report. These controlled API failures and oscillator
schedule counts are not evidence of audible output, real MIDI hardware, audio
interruption, Bluetooth routing, or Android lifecycle behavior. The
`tests/e2e/accessibility.spec.mjs` tests keyboard task completion, visible
focus/order, named-dialog dismissal/focus restoration, status semantics, and
reduced-motion CSS on desktop/mobile Chromium. Both specs are included in the
existing production Playwright CI gate; no duplicate CI job is needed.
Existing journeys cover simulated oscillator scheduling with parallel loops.
`test:e2e:production` builds/typechecks first and serves the production assets
instead of the dev server. CI runs the browser journeys against this target.
`loading-offline.spec.mjs` verifies offline interaction after load, external
requests, startup/storage errors, and production assets under a nested path.
Do not run Android sync/build concurrently with dev-server journeys: generated
asset changes can trigger Vite reloads and invalidate the test session.

Android requires an SDK (`ANDROID_HOME`), API 36, build tools 35.0.0, and a
Gradle-compatible JDK (CI uses 21; Java source compatibility is patched to 17).

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk" # macOS example
npm run check:android
```

This runs typecheck, builds/syncs web assets, reapplies the existing Capacitor
Java compatibility patch, then invokes the wrapper once for `assembleDebug
assembleRelease bundleRelease`. Failures propagate as a nonzero exit status.
CI's Android build job installs the SDK/JDK and uploads APKs/AAB. CI does not
exercise an Android device; those validation artifacts are unsigned. The
tag-triggered `.github/workflows/android-release.yml` signs and attaches an
APK to a GitHub Release when its signing secrets are configured (see the
README's GitHub Android release instructions). Do not commit signing secrets
or the keystore.

Build artifacts:

- `android/app/build/outputs/apk/debug/sonic-saucepan-debug-1.0.4-debug.apk`
- `android/app/build/outputs/apk/release/sonic-saucepan-release-1.0.4.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

Names can change with `versionName`; consult `output-metadata.json`.

## Android installation and inspection

Select one authorized test device (`adb devices -l`), and use `adb -s SERIAL`
for every operation when more than one device is attached. For an emulator,
start an existing AVD and wait for `getprop sys.boot_completed` to return `1`.

```bash
adb -s SERIAL install -r android/app/build/outputs/apk/debug/sonic-saucepan-debug-1.0.4-debug.apk
adb -s SERIAL shell am start -n com.sonicsaucepan.app.debug/com.sonicsaucepan.app.MainActivity
```

Repeat using a signed release APK and package `com.sonicsaucepan.app`.
For emulator-only smoke testing an unsigned release may be signed into a
**separate temporary copy** with the standard Android debug keystore using
`apksigner`; this is not production signing or Play Store validation. Do not
change release signing configuration just to make a smoke test pass.

Use `chrome://inspect` for the debug WebView and inspect UI/status/context,
native MIDI bridge results, and port-change events. Release must remain
non-debuggable: use UI/accessibility inspection and app-filtered logcat instead
of enabling WebView debugging. Logs supplement, never replace, actionable UI.

## Release checklist

- [ ] Record revision/environment and build variant for every matrix result.
- [ ] `npm test`, browser journeys, `check:build`, `check:android` pass.
- [ ] Focused AX1/AX2 browser checks pass; complete the accessibility manual checklist.
- [ ] Serve production web assets and verify A1/M2/L1.
- [ ] Install and launch both debug and test-signed release on a device/emulator.
- [ ] Complete A1/A2/M1-M3/N1-N2/L1-L2/S1/R1-R2 where applicable.
- [ ] Check failure status with Debug Footer off and graph in full view.
- [ ] Verify physical speaker/headphones/Bluetooth and USB MIDI; mark unavailable
      peripherals BLOCKED with a retest owner, not PASS.
- [ ] Verify release signing/deployment separately before distribution.
- [ ] Keep native iOS marked unsupported until a deployable project and device
      results exist.
- [ ] Restore screen timeout/rotation settings, remove test-only port forwarding,
      stop the emulator started for the test, and delete temporary signed copies.

## Validation record

The initial implementation run (2026-12-26, working tree) used macOS, Node 20.16.0, JDK 22.0.2 and
`Medium_Phone_API_35` (Android 15/API 35, arm64 emulator). The emulator was
started without audio output, so audible playback and hardware routing/MIDI
must be retested on a physical device. Its WebView was 127.0.6533.103.
CI uses Node 22/JDK 21; the newly added CI job has not yet run remotely.

| Check | Result |
| --- | --- |
| Typecheck and frontend unit tests | PASS (62 unit tests) |
| Production Chromium journeys, desktop/mobile | PASS (44 tests, including 18 platform smoke cases) |
| Debug APK, release APK, release AAB compilation | PASS |
| Debug emulator runtime | PASS: native bridge reports Android MIDI support and no outputs; oscillator scheduling, Home/return pause, explicit restart and visible no-output fallback verified. |
| Test-signed release emulator runtime | PASS: installed/launched non-debuggable release; playback UI, three Home/return cycles, screen-off/unlock, force-stop/relaunch persistence and native no-output status verified via Android accessibility. Audible output not verified. |
| Manual browser permission dialogs, rotation, timed screen dimming and two-minute listening | NOT RUN; controlled browser failures and explicit emulator lock/unlock do not replace these matrix rows. |
| Physical USB MIDI, speaker/headphones/Bluetooth listening | BLOCKED: no physical test device/peripherals; release tester must complete N2/R1/R2 and audible A1. |
| Native iOS | N/A: unsupported, no project. |

Separate Android 15/API 35 emulator run evidence for 2026-12-27 is
recorded in `test-results/android-device-smoke-2026-12-27.md`.

Loading/offline audit (2026-12-26, working tree): production Chromium desktop
and mobile passed offline-after-load interaction, startup/storage failure and
nested asset-path tests. Debug APK, release APK and release AAB compiled with
`VITE_BASE=/wrong-base/`; both APKs contained relative local asset URLs.
On a fresh Android 15/API 35 arm64 emulator with no default network, debug
and separately test-signed release both launched, added a chord, entered the
playing UI, and restored the chord after force-stop/relaunch. The emulator had
no audio output, so this is not evidence of audible playback. The release
test signature is not production signing. No service-worker/offline web
reload or physical-device result is claimed.
