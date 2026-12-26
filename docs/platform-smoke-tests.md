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
- **Screen wake:** no wake-lock request, keep-screen-on flag, or automatic
  unlock. The screen may dim/lock according to OS settings. Set a longer
  timeout for performance; locking should follow the background policy.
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
| A2 | W, D/R | Deny/block audio activation or simulate missing Web Audio; interrupt/suspend the context during playback. | No false playing state. Visible header status includes the error and instructions to return, check output/volume and tap Play; reload if the context is closed. Error is visible in full view and not just the console. | Screenshot/status text; automated missing API and resume rejection. |
| M1 | W | In a MIDI-capable browser on HTTPS/localhost, enable MIDI and accept permission; choose an output, play chord/bass/drums. Reload and reconnect. | Correct port/channels and note-on/off at the instrument; local audio still works. A reloaded page does not claim a live connection until reconnected. | MIDI monitor + listening; browser version/permission state. |
| M2 | W | Deny MIDI permission; use browser without Web MIDI or a non-secure origin; enable with no outputs. | Actionable visible status identifies permission/support/no-port failure and reconnect steps. MIDI toggle is off; local Play remains usable. A denial does not trigger repeated permission requests; only incompatible options use the no-options fallback. | Automated API mocks plus real browser permission check. |
| M3 | W, D/R | Disconnect selected MIDI output during playback; reconnect, reopen Key & MIDI, enable and select output. Force send/listener/discovery errors where possible. | No unhandled rejection or console-only failure; MIDI disabled with reconnect guidance, local playback remains available. On recovery the old MIDI error clears. Note-off/CC123 reaches an available instrument; assess stuck notes after unplug separately. | UI status + MIDI monitor; automated send failure/reconnect. |
| N1 | D/R | Enable MIDI on device without MIDI feature or with no attached output. | Native bridge is registered; unsupported/no-output is actionable, not a Web MIDI permission prompt. Local audio remains usable. | Android UI status; native `isSupported`/`listOutputs` results in debug. |
| N2 | D/R | Attach USB MIDI via OTG (and virtual MIDI app if available); enable, select port, play, detach/reattach. | Native output discovery and hotplug work; chord, drums, bass use configured channels. No stuck notes after pause/background. If no output is initially present, attach then explicitly reconnect. | Physical-device MIDI monitor; emulator alone insufficient. |
| L1 | W, D/R | Play, switch tab / press Home or open another Android activity for 30 seconds, return. | Scheduling stops and audio suspends; MIDI CC123 sent when connected. Visible “Playback paused in background” status; no automatic restart or catch-up burst. Tap Play restores playback from loop heads once. | MIDI/audio observation + status; web visibility test and native Home test. |
| L2 | D/R | Rotate five times; background/foreground three times; Back out and relaunch. Force-stop **only the test app**, then relaunch. | No crash/duplicate scheduler/listener; saved graph/settings retained. Recreated process starts paused; reconnect MIDI explicitly. Back/relaunch does not promise an in-memory cursor. | UI, filtered logcat, saved graph. |
| L3 | D/R | On disposable Android devices with backup enabled, save a named loop, perform a cloud backup/restore and a device-to-device transfer separately, then open the restored app. | Neither transfer restores the saved loop or settings. Existing backups made by older app versions are not deleted by this change. | Record OS/device, backup and transfer method, and restored app state; do not use personal data. |
| S1 | W, D/R | On an isolated test device set a 30-second screen timeout; leave playback untouched for 45 seconds, then manually lock/unlock. Restore timeout afterward. | App does not request a wake lock or keep-screen-on. If OS locks/hides it, playback pauses; unlock does not auto-resume. Timing of browser dimming is OS-dependent, not an app guarantee. | OS display state + audio/MIDI/status; record timeout. |
| R1 | W, D/R | Play through speaker, then wired/USB headphones; connect/disconnect while playing. Adjust system media volume. | Output follows OS route; no duplicate/unexpected playback. If context is interrupted, actionable status and explicit Play recovery. No in-app route-selection claim. | Physical listening; route/volume recorded. |
| R2 | W, D/R | Pair Bluetooth audio, switch speaker/Bluetooth, disconnect; receive an interruption/call on a test device. | Follow OS focus/routing rules. Non-running audio context pauses with recovery status; no automatic background playback. Record Bluetooth latency rather than claiming low latency. | Physical listening and context/status; emulator insufficient. |
| B1 | W | Run typecheck and production build, serve the built `dist`, repeat A1/M2/L1. | No TypeScript/bundler/import failures; production assets load (not just Vite dev). | Build log + production smoke. |
| B2 | D/R | Sync and build debug APK, release APK and release AAB; install each APK and launch offline. | Java/SDK/resources/plugin registration compile; packaged local assets render. Both installed variants launch. Unsigned release compilation alone is **build-only**, not deployability. | Build log + installation/launch evidence. |
| B3 | W, D/R | Load assets, disable network, then add a chord and play. For web, also serve production assets under a nested path. | No external font or other network dependency for the loaded workspace; playback schedules and edits persist locally. Relative assets load under the nested path and in Capacitor. Web offline reload is not guaranteed. | Production browser tests plus offline device run; audible output requires listening. |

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
desktop/mobile Chromium. These are controlled API failures, not device tests.
Existing journeys cover successful oscillator scheduling with parallel loops.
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
exercise an Android device. Release outputs are unsigned without configured
signing; do not add signing secrets to source or logs.

Build artifacts:

- `android/app/build/outputs/apk/debug/sonic-saucepan-debug-1.0.2-debug.apk`
- `android/app/build/outputs/apk/release/sonic-saucepan-release-1.0.2.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

Names can change with `versionName`; consult `output-metadata.json`.

## Android installation and inspection

Select one authorized test device (`adb devices -l`), and use `adb -s SERIAL`
for every operation when more than one device is attached. For an emulator,
start an existing AVD and wait for `getprop sys.boot_completed` to return `1`.

```bash
adb -s SERIAL install -r android/app/build/outputs/apk/debug/sonic-saucepan-debug-1.0.2-debug.apk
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
