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

- A new workspace starts empty. Tap **Add C** (or the current key's starting chord), or choose a different first chord in **The progression**. Existing work is restored on return.
- Tap **+** inside a graph node to copy its chord and settings into a new step immediately after it; tap **×** to remove that node. Select the new step and choose a different chord or family to change it. The graph toolbar provides keyboard-accessible copy and remove buttons for the selected chord.
- Tap a step or graph node to select it. In **Change** mode, the picker replaces that step rather than adding one. Use **Edit selected chord** for duration, mute, and sound overrides; custom notes and loop-start controls are under **Advanced**. On mobile, details open as a bottom sheet.
- Expand **Chord notes** to see the selected chord on a piano, as a full guitar shape, or as a three-note guitar shape. The panel follows the playing chord in the selected loop during playback, and returns to the selected chord when paused. Piano offers an octave, a compact voicing, and voice leading relative to the preceding chord in that loop; the latter two are suggestions and do not change playback. These voicing views show at least 12 tones, expanding as needed to include all notes. Piano highlights the root, and piano and guitar list chord degrees below the notes; custom chords have no assigned root or degrees. Use **Previous** and **Next** to browse full guitar shapes, including barre chords. Triads use three adjacent strings and offer buttons for inversions and available lowest-note string/fret positions; omitted chord notes are labelled. Guitar diagrams use standard tuning and may differ from the playback voicing. Both **Progression** and **Chord notes** can be collapsed, and their open/closed state is remembered on the device.
- Graph nodes start collapsed. Two-chord loops show curved arrows in opposite directions to distinguish the transitions. Tap the selected node again to open its radial chord groups, then tap a group to reveal its chords in a wide fan (up to 240 degrees) centered on that group. Choosing a chord replaces that node's chord. Tap the node again or tap empty graph space to collapse the picker without losing your selection. On narrow screens the expanded picker gets more space; scroll down to reach the editor or close the picker to restore the usual layout.
- Press **Play** to hear the loop. An amber triangle marks playing chords independently of your selected edit step. Selected steps have a check mark and selected graph nodes have a double outline, so these states do not depend on colour alone. Open **Sound** for tempo, timing, effects, and instrument settings; playback continues while you edit.
- In **Sound**, choose global effects and a bass pattern; chord-specific overrides still apply. The global bass button silences all bass, including overrides. Turn on the metronome during playback and choose a click or synthesized backbeat, four-on-the-floor, half-time, funk, or Latin-inspired drums. Quarter- or eighth-note spacing controls the click or hi-hat; drum patterns adapt to the time signature. BPM counts quarter notes.
- Open **Loop actions → Add parallel loop**, then choose its first chord. **Cancel** or Escape leaves the loop unchanged. Parallel loops have separate progression rows and play simultaneously. **Clear workspace** removes all chords and parallel loops after confirmation, with an option to save first; saved loops and sound settings remain untouched. In the empty workspace, choose a first chord to start again.
- Drag a node to move it, drag empty graph space to pan, and pinch or scroll over the graph to zoom. **Fit loop** centers and scales the whole graph. Automatic framing and scroll zoom ease smoothly; pinch and drag follow your gestures. Nodes gently float without changing their saved positions, and a brief highlight follows each playback transition. Reduced-motion preferences make viewport changes immediate and disable floating, animated glow, and transition highlights.
- Copying a node avoids existing nodes and connections where possible. If a loop becomes too crowded to insert another node cleanly, it is spread out automatically; undo restores its previous arrangement. Dragging can move nodes across connections; nearby nodes separate and the layout relaxes after release instead of locking at an obstruction.
- Use the **Full view** icon beside **Fit loop** to hide the editor and give the graph the full workspace while keeping playback controls available. Select a node and use the plus icon beside **Sound** to copy it, or the trash icon to remove it immediately. Removing the sole node of a parallel loop removes that loop; removing the last chord leaves an empty workspace. Use **Undo** and **Redo** in the graph controls to reverse or repeat graph edits, including removals, in either view. History lasts for the current session and resets when loading a loop, clearing the workspace, or changing key. The **Sound** icon opens sound and rhythm settings directly. **Exit full view** restores the editor; Escape also exits and collapses the radial picker.
- Open **Loops** to save or load progressions. They are stored locally on the device.
- Open **Connect MIDI** to choose a key and enable and configure MIDI output. MIDI availability depends on the device and browser; after reloading, use **Reconnect MIDI** to restore the connection.

