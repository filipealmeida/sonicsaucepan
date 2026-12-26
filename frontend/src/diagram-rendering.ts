import { semitoneToNote } from "./chord-catalog";
import { guitarBarre, guitarDiagramStartFret, pianoVoicingRange, type GuitarShape } from "./chord-diagrams";
import { escapeAttr, escapeHtml } from "./html";

export function pianoDiagram(notes: number[], names: string[], root: number | null): string {
  const white = [0, 2, 4, 5, 7, 9, 11];
  const black = [{ note: 1, left: 1 }, { note: 3, left: 2 }, { note: 6, left: 4 }, { note: 8, left: 5 }, { note: 10, left: 6 }];
  const label = (note: number) => names[notes.indexOf(note)] ?? semitoneToNote(note, false);
  const isRoot = (note: number) => note === root && notes.includes(note);
  const keyLabel = (note: number) => `${isRoot(note) ? '<small>root</small>' : ""}<span>${escapeHtml(label(note))}</span>`;
  const rootLabel = root !== null && notes.includes(root) ? `; root ${label(root)}` : "";
  return `<div class="piano-diagram" role="img" aria-label="Piano octave: ${escapeAttr(names.join(", ") + rootLabel)}">
    ${white.map((note) => `<div class="piano-white ${notes.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}">${keyLabel(note)}</div>`).join("")}
    ${black.map(({ note, left }) => `<div class="piano-black ${notes.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}" style="left: ${left * 100 / 7}%">${notes.includes(note) ? keyLabel(note) : ""}</div>`).join("")}
  </div>`;
}

export function pianoVoicingDiagram(midi: number[], notes: number[], names: string[], root: number | null): string {
  const whiteClasses = [0, 2, 4, 5, 7, 9, 11];
  const isWhite = (note: number) => whiteClasses.includes(note % 12);
  const { first, last } = pianoVoicingRange(midi);
  const white = Array.from({ length: last - first + 1 }, (_, index) => first + index).filter(isWhite);
  const black = Array.from({ length: last - first + 1 }, (_, index) => first + index).filter((note) => !isWhite(note));
  const name = (note: number) => names[notes.indexOf(note % 12)] ?? semitoneToNote(note % 12, false);
  const label = (note: number) => `${name(note)}${Math.floor(note / 12) - 1}`;
  const isRoot = (note: number) => midi.includes(note) && note % 12 === root;
  const showKeyLabels = white.length <= 12;
  const keyLabel = (note: number) => showKeyLabels ? `${isRoot(note) ? '<small>root</small>' : ""}<span>${escapeHtml(midi.includes(note) ? label(note) : name(note))}</span>` : "";
  return `<div class="piano-range-scroll"><div class="piano-diagram" role="img" aria-label="Suggested piano voicing: ${escapeAttr(midi.map(label).join(", "))}">
    ${white.map((note) => `<div class="piano-white ${midi.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}">${keyLabel(note)}</div>`).join("")}
    ${black.map((note) => {
      const left = white.filter((value) => value < note).length * 100 / white.length;
      const transform = note === first ? "translateX(0)" : note === last ? "translateX(-100%)" : "translateX(-50%)";
      return `<div class="piano-black ${midi.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}" style="left:${left}%;width:${Math.min(9, 70 / white.length)}%;transform:${transform}">${midi.includes(note) ? keyLabel(note) : ""}</div>`;
    }).join("")}
  </div></div>${showKeyLabels ? "" : '<p class="diagram-message">Wide voicing; note names are shown below.</p>'}`;
}

export function guitarDiagram(shape: GuitarShape, notes: number[], names: string[], showBarre = false): string {
  const tuning = [40, 45, 50, 55, 59, 64];
  const start = guitarDiagramStartFret(shape);
  const barre = showBarre ? guitarBarre(shape) : null;
  const strings = tuning.map((_, index) => {
    const x = 35 + index * 27;
    const fret = shape[index];
    const marker = fret === null ? "×" : fret === 0 ? "○" : "";
    const pitch = fret === null ? 0 : (tuning[index] + fret) % 12;
    const name = names[notes.indexOf(pitch)] ?? semitoneToNote(pitch, false);
    const y = 44 + ((fret ?? 0) - start + 0.5) * 32;
    return `<line x1="${x}" y1="44" x2="${x}" y2="204" class="guitar-string"/>
      <text x="${x}" y="32" class="guitar-marker">${marker}</text>
      ${fret !== null && fret > 0 ? `<circle cx="${x}" cy="${y}" r="10" class="guitar-dot"/><text x="${x}" y="${y + 4}" class="guitar-note">${escapeHtml(name)}</text>` : ""}
      <text x="${x}" y="225" class="guitar-string-label">${["E", "A", "D", "G", "B", "e"][index]}</text>`;
  }).join("");
  const barreDescription = barre ? `; barre at fret ${barre.fret}, strings ${6 - barre.from} to ${6 - barre.to}` : "";
  return `<svg class="guitar-diagram" viewBox="0 0 205 235" role="img" aria-label="Guitar shape, strings 6 to 1: ${shape.map((fret) => fret === null ? "muted" : fret === 0 ? "open" : `fret ${fret}`).join(", ")}${barreDescription}">
    ${Array.from({ length: 6 }, (_, index) => `<line x1="35" y1="${44 + index * 32}" x2="170" y2="${44 + index * 32}" class="guitar-fret ${index === 0 && start === 1 ? "guitar-nut" : ""}"/>`).join("")}
    ${start > 1 ? `<text x="10" y="65" class="guitar-string-label">${start}fr</text>` : ""}
    ${barre ? `<line x1="${35 + barre.from * 27}" x2="${35 + barre.to * 27}" y1="${44 + (barre.fret - start + 0.5) * 32}" y2="${44 + (barre.fret - start + 0.5) * 32}" class="guitar-barre"/>` : ""}${strings}
  </svg>`;
}
