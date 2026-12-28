import type { AppState, GraphNode } from "./app-state";
import { semitoneToNote } from "./chord-catalog";
import { effectiveNodeChordLabel, voiceChord } from "./chord-playback";
import { bassPosition, chordDegree, fullChordShapes, guitarBarre, threeNoteSubset, triadShapes, voiceLedPianoVoicing, type GuitarShape } from "./chord-diagrams";
import { diagramNotes } from "./chord-sheet";
import { bindDiagramPlayback, pianoDiagram, pianoVoicingDiagram, guitarDiagram } from "./diagram-rendering";
import { escapeHtml } from "./html";
import { progressionGroups } from "./loop-graph";

type DiagramView = "piano" | "guitar" | "triads";
type PianoView = "octave" | "compact" | "voice-leading";

function precedingDiagramNode(state: AppState, node: GraphNode): GraphNode | null {
  const group = progressionGroups(state.graph).find((nodes) => nodes.some((entry) => entry.id === node.id));
  if (!group || group.length < 2) return null;
  const index = group.findIndex((entry) => entry.id === node.id);
  return group[(index - 1 + group.length) % group.length];
}

export function createChordNotesPanel({ root, getState, diagramNode, isPlaying, isEditing, playMidiNote }: {
  root: HTMLElement;
  getState: () => AppState;
  diagramNode: (state: AppState) => GraphNode | null;
  isPlaying: (node: GraphNode) => boolean;
  isEditing: () => boolean;
  playMidiNote: (midi: number) => void;
}) {
  let diagramView: DiagramView = "piano";
  let pianoView: PianoView = "octave";
  let triadInversion = 0;
  let triadPosition = "";
  let guitarShapeKey = "";
  let guitarShapeIndex = 0;
  let guitarShapes: GuitarShape[] = [];

  function buildChordNotes(state: AppState): string {
    const node = diagramNode(state);
    if (!node) return '<p class="diagram-message">Select a chord to see its notes.</p>';
    const { notes, names, root, midi } = diagramNotes(state, node);
    if (!notes.length) return '<p class="diagram-message">Notes are unavailable for this chord.</p>';
    const noteName = (note: number) => names[notes.indexOf(note)] ?? semitoneToNote(note, false);
    let displayedNotes = notes;
    let displayedNames = names;
    let diagram = "";
    if (diagramView === "piano") {
      const previous = precedingDiagramNode(state, node);
      const previousNotes = previous ? diagramNotes(state, previous).midi : [];
      const voicing = pianoView === "voice-leading" && previousNotes.length
        ? voiceLedPianoVoicing(notes, previousNotes)
        : voiceChord(midi, state.settings.chordVoicing);
      if (pianoView !== "octave") {
        displayedNotes = voicing.map((note) => note % 12);
        displayedNames = voicing.map((note) => `${noteName(note % 12)}${Math.floor(note / 12) - 1}`);
      }
      const description = pianoView === "compact"
        ? "Current playback voicing from the global chord setting. Already sounding or scheduled notes may differ."
        : previous && previousNotes.length
          ? `Suggested voice leading from the original notes of ${effectiveNodeChordLabel(state, previous)} in this loop. This is not applied to playback.`
          : "No preceding chord available; showing the current playback voicing from the global chord setting.";
      diagram = `<div class="piano-view-controls" role="group" aria-label="Piano view">
        ${(["octave", "compact", "voice-leading"] as const).map((view) => `<button type="button" data-piano-view="${view}" data-focus-key="piano-${view}" aria-pressed="${pianoView === view}">${view === "octave" ? "Octave" : view === "compact" ? "Compact" : "Voice leading"}</button>`).join("")}
        </div>${pianoView === "octave"
          ? `${pianoDiagram(notes, names, root)}<p class="diagram-message">Pitch classes in one octave, not the playback voicing. Select a key to hear its note.</p>`
          : `${pianoVoicingDiagram(voicing, notes, names, root)}<p class="diagram-message">${escapeHtml(description)}</p>`}`;
    } else if (diagramView === "guitar") {
      const key = `${node.id}:${notes.join(",")}`;
      if (guitarShapeKey !== key) {
        guitarShapeKey = key;
        guitarShapeIndex = 0;
        guitarShapes = fullChordShapes(notes);
      }
      const shape = guitarShapes[guitarShapeIndex];
      const barre = shape ? guitarBarre(shape) : null;
      diagram = shape ? `${guitarDiagram(shape, notes, names, true)}
        <div class="guitar-position-controls" role="group" aria-label="Guitar positions"><button type="button" data-guitar-prev data-focus-key="guitar-prev" aria-label="Previous guitar position" ${guitarShapes.length <= 1 ? "disabled" : ""}>Previous</button><span role="status">Position ${guitarShapeIndex + 1} of ${guitarShapes.length}</span><button type="button" data-guitar-next data-focus-key="guitar-next" aria-label="Next guitar position" ${guitarShapes.length <= 1 ? "disabled" : ""}>Next</button></div>
        ${barre ? `<p class="diagram-message">Barre fret ${barre.fret}, strings ${6 - barre.from}–${6 - barre.to}.</p>` : ""}
        <p class="diagram-message">Suggested shape in standard tuning; changing position does not change playback. Select a fret or open-string marker to hear its note.</p>` : '<p class="diagram-message">No playable full chord shape found in standard tuning. Playback is unchanged.</p>';
    } else {
      const subset = threeNoteSubset(notes);
      if (subset.length < 3) {
        diagram = '<p class="diagram-message">At least three distinct notes are needed for a three-note shape. Playback is unchanged.</p>';
      } else {
        const shapes = triadShapes(subset, triadInversion);
        const positions = [...new Set(shapes.map((shape) => {
          const position = bassPosition(shape);
          return `${position.string}:${position.fret}`;
        }))].sort((a, b) => {
          const [as, af] = a.split(":").map(Number);
          const [bs, bf] = b.split(":").map(Number);
          return af - bf || bs - as;
        });
        const defaultPosition = positions[0] ?? "";
        positions.sort((a, b) => {
          const [as, af] = a.split(":").map(Number);
          const [bs, bf] = b.split(":").map(Number);
          return bs - as || af - bf;
        });
        if (!positions.includes(triadPosition)) triadPosition = defaultPosition;
        const shape = shapes.find((entry) => {
          const position = bassPosition(entry);
          return `${position.string}:${position.fret}` === triadPosition;
        });
        const omitted = notes.filter((note) => !subset.includes(note));
        const ordered = [...subset.slice(triadInversion), ...subset.slice(0, triadInversion)];
        const conventional = [3, 4].includes((subset[1] - subset[0] + 12) % 12) && [6, 7, 8].includes((subset[2] - subset[0] + 12) % 12);
        diagram = `<div class="diagram-controls">
          <div><span class="diagram-control-label">Inversion</span><div class="diagram-button-group" role="group" aria-label="Inversion">${[0, 1, 2].map((index) => `<button type="button" data-diagram-inversion="${index}" data-focus-key="diagram-inversion-${index}" aria-pressed="${index === triadInversion}">${["Root", "1st", "2nd"][index]} · ${escapeHtml(noteName(subset[index]))}</button>`).join("")}</div></div>
          <div><span class="diagram-control-label">Lowest note position · string / fret</span><div class="diagram-button-group" role="group" aria-label="Lowest note position">${positions.length ? positions.map((position) => {
            const [string, fret] = position.split(":");
            const fretLabel = fret === "0" ? "open" : `fret ${fret}`;
            return `<button type="button" data-diagram-position="${position}" data-focus-key="diagram-position-${position}" aria-label="String ${string} · ${fretLabel}" aria-pressed="${position === triadPosition}">${string} · ${fretLabel}</button>`;
          }).join("") : '<span class="diagram-message">No playable positions</span>'}</div></div>
        </div>
        ${shape ? guitarDiagram(shape, notes, names) : '<p class="diagram-message">No playable adjacent-string shape found for this inversion.</p>'}
        <p class="diagram-message">Suggested ${conventional ? "triad" : "three-note subset"}: ${escapeHtml(ordered.map(noteName).join(" – "))}${omitted.length ? ` · Omitted: ${escapeHtml(omitted.map(noteName).join(" – "))}` : ""}. Standard tuning; changing the shape does not change playback. Select a fret or open-string marker to hear its note.</p>`;
      }
    }
    return `<div class="diagram-tabs" role="group" aria-label="Chord diagram view">
      ${(["piano", "guitar", "triads"] as const).map((view) => `<button type="button" data-diagram-view="${view}" data-focus-key="diagram-${view}" aria-pressed="${diagramView === view}">${view === "piano" ? "Piano" : view === "guitar" ? "Guitar" : "Triads"}</button>`).join("")}
      </div>${diagram}${diagramView !== "triads" && root !== null
        ? `<div class="chord-note-list chord-note-degrees" aria-label="Chord notes and degrees">${displayedNotes.map((note, index) => `<span><strong>${escapeHtml(displayedNames[index])}</strong><small>${escapeHtml(chordDegree(note, root, node.chordName))}</small></span>`).join("")}</div>`
        : `<p class="chord-note-list">${escapeHtml(displayedNames.join(" – "))}</p>${diagramView !== "triads" && node.customChordEnabled ? '<p class="diagram-message">Root and degrees are not assigned to custom chords.</p>' : ""}`}`;
  }

  function updateChordNotes(): void {
    const state = getState();
    const node = diagramNode(state);
    const panel = root.querySelector<HTMLElement>("[data-chord-notes-body]");
    const summary = root.querySelector<HTMLElement>("[data-chord-notes-summary]");
    const groups = progressionGroups(state.graph);
    const groupIndex = node ? groups.findIndex((group) => group.some((entry) => entry.id === node.id)) : -1;
    const stepIndex = node && groupIndex >= 0 ? groups[groupIndex].findIndex((entry) => entry.id === node.id) : -1;
    const playing = node !== null && isPlaying(node);
    const previous = node ? precedingDiagramNode(state, node) : null;
    const key = JSON.stringify([node, node && diagramNotes(state, node), previous, previous && diagramNotes(state, previous), state.settings.chordVoicing]);
    if (summary) {
      const notes = node && !isEditing() ? diagramNotes(state, node).names : [];
      summary.textContent = node
        ? `${playing ? "Playing" : "Selected"} · ${groupIndex >= 0 ? `Loop ${groupIndex + 1}, step ${stepIndex + 1} · ` : ""}${effectiveNodeChordLabel(state, node)}${node.muted ? " · muted" : ""}${!isEditing() ? ` · ${notes.length ? notes.join(" – ") : "Notes unavailable"}` : ""}`
        : "No chord selected";
    }
    if (!panel || panel.dataset.chordKey === key) return;
    const active = document.activeElement;
    const focusKey = (active instanceof HTMLElement || (typeof SVGElement !== "undefined" && active instanceof SVGElement)) && panel.contains(active)
      ? active.dataset.focusKey
      : undefined;
    panel.dataset.chordKey = key;
    panel.innerHTML = buildChordNotes(state);
    bindChordNotes(panel);
    if (focusKey) {
      const target = panel.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)
        ?? panel.querySelector<HTMLElement>("[data-diagram-position][aria-pressed='true']")
        ?? panel.querySelector<HTMLElement>("[data-diagram-inversion][aria-pressed='true']")
        ?? panel.querySelector<HTMLElement>("[data-diagram-view][aria-pressed='true']");
      target?.focus({ preventScroll: true });
    }
  }

  function bindChordNotes(panel: HTMLElement): void {
    bindDiagramPlayback(panel, playMidiNote);
    const refresh = (focusKey: string) => {
      panel.innerHTML = buildChordNotes(getState());
      bindChordNotes(panel);
      panel.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)?.focus({ preventScroll: true });
    };
    panel.querySelectorAll<HTMLButtonElement>("[data-diagram-view]").forEach((button) => {
      button.addEventListener("click", () => {
        const view = button.dataset.diagramView;
        if (view !== "piano" && view !== "guitar" && view !== "triads") return;
        diagramView = view;
        refresh(`diagram-${view}`);
      });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-piano-view]").forEach((button) => {
      button.addEventListener("click", () => {
        const view = button.dataset.pianoView;
        if (view !== "octave" && view !== "compact" && view !== "voice-leading") return;
        pianoView = view;
        refresh(`piano-${view}`);
      });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-diagram-inversion]").forEach((button) => {
      button.addEventListener("click", () => {
        triadInversion = Number(button.dataset.diagramInversion);
        triadPosition = "";
        refresh(`diagram-inversion-${triadInversion}`);
      });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-diagram-position]").forEach((button) => {
      button.addEventListener("click", () => {
        triadPosition = button.dataset.diagramPosition ?? "";
        refresh(`diagram-position-${triadPosition}`);
      });
    });
    panel.querySelector<HTMLButtonElement>("[data-guitar-next]")?.addEventListener("click", () => {
      guitarShapeIndex = (guitarShapeIndex + 1) % guitarShapes.length;
      refresh("guitar-next");
    });
    panel.querySelector<HTMLButtonElement>("[data-guitar-prev]")?.addEventListener("click", () => {
      guitarShapeIndex = (guitarShapeIndex - 1 + guitarShapes.length) % guitarShapes.length;
      refresh("guitar-prev");
    });
  }

  return { update: updateChordNotes, build: buildChordNotes, bind: bindChordNotes };
}
