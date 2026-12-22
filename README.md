# Sonic Saucepan

Sonic Saucepan is a cross-platform (iOS, Android, Web) audio application that allows users to visually build chord progression loops using a graph-based state machine. It requires zero musical background, acting as a sandbox for sonic exploration.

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

- iOS project generation and deploy scripts are not configured in this repository yet.

## Frontend Functionality And UI Usage

### What the frontend does

- Provides an interactive visual interface for creating and editing looping chord progressions.
- Plays audio in-app via Web Audio.
- Supports MIDI output routing when enabled and available.
- Saves session state and user settings locally.

### How to use the interface

- Tap **Add chord**, then choose a chord to insert after the selected step. Nothing changes until you choose; **Cancel** leaves the loop unchanged. Choose a different family to explore more options.
- Tap a step or graph node to select it. In **Change** mode, the picker replaces that step rather than adding one. Use **Edit selected chord** for duration, mute, and sound overrides; custom notes and loop-start controls are under **Advanced**. On mobile, details open as a bottom sheet.
- Graph nodes start collapsed. Tap the selected node again to open its radial chord groups, then tap a group to reveal its chords in a wide fan (up to 240 degrees) centered on that group. Choosing a chord replaces that node's chord. Tap empty graph space or **Close picker** to collapse it without losing your selection. On narrow screens the expanded picker gets more space; scroll down to reach the editor or close the picker to restore the usual layout.
- Press **Play** to hear the loop. A peach indicator marks playing chords independently of your selected edit step. Open **Sound** for tempo, timing, effects, and instrument settings; playback continues while you edit.
- In **Sound**, choose global effects and a bass pattern; chord-specific overrides still apply. The global bass button silences all bass, including overrides. Turn on the metronome during playback and choose a click or synthesized backbeat, four-on-the-floor, half-time, funk, or Latin-inspired drums. Quarter- or eighth-note spacing controls the click or hi-hat; drum patterns adapt to the time signature. BPM counts quarter notes.
- Open **Loop actions → Add parallel loop**, then choose its first chord. Parallel loops have separate progression rows and play simultaneously.
- Drag a node to move it, drag empty graph space to pan, and pinch to zoom. Magnifier controls adjust zoom; **Fit loop** centers and scales the whole graph. Nodes gently float without changing their saved positions, and a brief highlight follows each playback transition. Reduced-motion preferences disable the floating, animated glow, transition highlights, and automatic movement.
- Use **Full view** beside **Fit loop** to hide the editor and give the graph the full workspace while keeping playback controls available. A **Sound** button in the graph panel opens sound and rhythm settings directly. **Exit full view** restores the editor; Escape also exits and collapses the radial picker.
- Open **Loops** to save or load progressions. They are stored locally on the device.
- Open **Connect MIDI** to choose a key and enable and configure MIDI output. MIDI availability depends on the device and browser; after reloading, use **Reconnect MIDI** to restore the connection.

