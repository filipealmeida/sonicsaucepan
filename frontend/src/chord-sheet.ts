import type { AppState, GraphNode } from "./app-state";
import { findChordInCatalog, noteToSemitone, semitoneToNote } from "./chord-catalog";
import { chordToMidi, chordTonesFromIntervals, effectiveNodeChordLabel, normalizeRootToken, resolveNodeCustomPlaybackData } from "./chord-playback";
import { fullChordShapes, pitchClasses, type GuitarShape } from "./chord-diagrams";
import { guitarDiagram, pianoDiagram } from "./diagram-rendering";
import { escapeHtml } from "./html";
import { progressionGroups } from "./loop-graph";
import { bpcLabel, effectiveBeatsPerChordForNode } from "./settings-logic";

export function diagramNotes(state: AppState, node: GraphNode): { notes: number[]; names: string[]; root: number | null; midi: number[] } {
  const custom = resolveNodeCustomPlaybackData(state, node);
  if (node.customChordEnabled === true && !custom) return { notes: [], names: [], root: null, midi: [] };
  const match = custom ? null : findChordInCatalog(state.catalog, node.chordName, node.chordId);
  const chord = match ? state.catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
  const midi = custom?.midiNotes ?? (chord ? chordToMidi(chord) : []);
  const notes = pitchClasses(midi);
  const sourceNames = !custom && chord
    ? chordTonesFromIntervals(chord, state.settings.centralTone)
    : custom?.tonesText.split(/\s+/) ?? [];
  const preferFlats = node.chordName.includes("b") || state.settings.centralTone.includes("b");
  const names = notes.map((note) => sourceNames.find((name) => noteToSemitone(name) === note) ?? semitoneToNote(note, preferFlats));
  const rootName = chord?.root || chord?.full_name.match(/^([A-Ga-g][#b]?)/)?.[1];
  const root = node.customChordEnabled === true || !rootName ? null : noteToSemitone(normalizeRootToken(rootName));
  return { notes, names, root, midi };
}

export function buildChordSheet(state: AppState): string | null {
  const groups = progressionGroups(state.graph);
  if (!groups.length) return null;
  const shapes = new Map<string, GuitarShape | null>();
  return `
    <div class="chord-sheet-toolbar">
      <strong>Chord sheet preview</strong>
      <div><button type="button" data-sheet-print>Print / Save as PDF</button><button type="button" data-sheet-close aria-label="Close chord sheet">×</button></div>
    </div>
    <article class="chord-sheet">
      <header class="chord-sheet-header">
        <h1 id="chord-sheet-title">${escapeHtml((state.savedLoopDraft.trim() || "Untitled loop").replaceAll("_", " "))}</h1>
        <p>${state.settings.bpm} BPM · ${escapeHtml(state.settings.timeSignature)} time · Central tone ${escapeHtml(state.settings.centralTone)}</p>
      </header>
      <p class="chord-sheet-note">A printable reference to the loop steps and notes, not a record of the playback voicing. Piano diagrams show pitch classes; guitar diagrams are suggested shapes in standard tuning. Suggestions may differ from playback and do not change it.</p>
      ${groups.map((group, groupIndex) => `<section class="chord-sheet-group">
        <h2>${groups.length > 1 ? `Loop ${groupIndex + 1} · plays in parallel` : "Progression"}</h2>
        <div class="chord-sheet-steps">${group.map((node, index) => {
          const { notes, names, root } = diagramNotes(state, node);
          const key = notes.join(",");
          if (notes.length && !shapes.has(key)) shapes.set(key, fullChordShapes(notes)[0] ?? null);
          const shape = shapes.get(key);
          return `<section class="chord-sheet-step">
            <h3>${index + 1}. ${escapeHtml(effectiveNodeChordLabel(state, node))}</h3>
            <p>${escapeHtml(bpcLabel(effectiveBeatsPerChordForNode(state, node.id)))}${node.muted ? " · muted" : ""}</p>
            ${notes.length ? `<p class="chord-sheet-notes">${escapeHtml(names.join(" – "))}</p>
              <div class="chord-sheet-diagrams">
                <div><h4>Piano</h4>${pianoDiagram(notes, names, root)}</div>
                <div><h4>Guitar</h4>${shape ? guitarDiagram(shape, notes, names, true) : "<p>No playable full chord shape found in standard tuning.</p>"}</div>
              </div>` : "<p>Notes are unavailable for this chord.</p>"}
          </section>`;
        }).join("")}</div>
      </section>`).join("")}
    </article>`;
}
