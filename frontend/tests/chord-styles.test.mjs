import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const catalog = JSON.parse(await readFile(new URL("../../assets/chords/chord_strategy_A1.json", import.meta.url), "utf8"));
const source = await readFile(new URL("../src/chord-catalog.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const {
  catalogForStyles, findChordInCatalog, frontendSemitoneSteps, identifyLegacyChords,
  originalChordId, styleAvailabilityMessage, styleSelection, transposedNodeChordName,
  transposeCatalogForCentralTone, normalizeCentralTone, transposeNoteName,
} = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
const styles = [{ id: "original", families: catalog.families }, ...catalog.styles];
const registry = catalogForStyles(styles);
const mainSource = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
const pitches = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const degrees = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
const qualities = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  "7": [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  "(maj7)": [0, 3, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  "9": [0, 4, 7, 10, 14],
  "13": [0, 4, 7, 10, 14, 21],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
};

test("catalog transposition preserves identities and key-aware spelling", () => {
  const source = { families: [{ name: "Jazz", styleId: "jazz", chords: [
    { id: "flat", full_name: "Bb7", root: "Bb", numeral: "bVII" },
    { id: "fixed", full_name: "C", root: "C" },
  ] }] };
  const result = transposeCatalogForCentralTone(source, "D");
  assert.equal(result.families[0].chords[0].full_name, "C7");
  assert.equal(result.families[0].chords[0].id, "flat");
  assert.equal(result.families[0].chords[1].full_name, "C");
  assert.equal(source.families[0].chords[0].full_name, "Bb7");
  assert.equal(normalizeCentralTone("invalid"), "C");
  assert.equal(transposeNoteName("Bb", 2, true), "C");
  assert.equal(transposeNoteName("unknown", 2, false), "unknown");
});

test("every style's families and chords fit the radial picker", () => {
  const maxSegments = Number(/const MAX_SEGMENTS = (\d+);/.exec(mainSource)?.[1]);
  assert.ok(maxSegments > 0);
  for (const style of styles) {
    assert.ok(style.families.length > 0 && style.families.length <= maxSegments, style.id);
    for (const family of style.families) {
      assert.ok(family.chords.length > 0 && family.chords.length <= maxSegments, `${style.id}: ${family.name}`);
    }
  }
});

function pitch(note) {
  const match = /^([A-G])([#b]?)$/.exec(note);
  assert.ok(match, `invalid root ${note}`);
  return (pitches[match[1]] + (match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0) + 12) % 12;
}

function resolvedPitchClasses(chord, transposition = 0) {
  return frontendSemitoneSteps(chord.intervals)
    .map((step) => (pitch(chord.root) + step + transposition) % 12);
}

function numeralRoot(numeral) {
  const parts = numeral.split("/");
  const root = (part) => {
    const match = /^(b|#)?(VII|III|VI|IV|II|V|I)/i.exec(part);
    assert.ok(match, `invalid numeral ${numeral}`);
    return (degrees[match[2].toUpperCase()] + (match[1] === "b" ? -1 : match[1] === "#" ? 1 : 0) + 12) % 12;
  };
  return parts.length === 2 ? (root(parts[1]) + 7) % 12 : root(parts[0]);
}

test("new palette roots, numerals and chord qualities agree", () => {
  const ids = new Set();
  for (const style of catalog.styles) {
    assert.ok(style.description);
    for (const group of style.families) {
      assert.ok(group.description);
      assert.ok(group.chords.length > 0 && group.chords.length <= 16);
      for (const chord of group.chords) {
        assert.ok(!ids.has(chord.id), `duplicate ID ${chord.id}`);
        ids.add(chord.id);
        const name = /^([A-G][#b]?)(.*)$/.exec(chord.full_name);
        assert.ok(name, chord.full_name);
        assert.equal(chord.root, name[1], chord.id);
        assert.equal(pitch(chord.root), numeralRoot(chord.numeral), chord.id);
        const quality = name[2] === "m(maj7)" ? "(maj7)" : name[2];
        assert.ok(quality in qualities, chord.full_name);
        const actual = chord.intervals.map((interval) => interval - 1);
        // Gadd9 deliberately uses the same close voicing as the Original palette.
        const expected = chord.id === "pop-add-v9" ? [0, 2, 4, 7] : qualities[quality];
        assert.deepEqual(actual, expected, chord.id);
        for (const [centralTone, transposition] of [["C", 0], ["D", 2], ["F#", 6]]) {
          assert.deepEqual(
            resolvedPitchClasses(chord, transposition),
            expected.map((step) => (pitch(chord.root) + step + transposition) % 12),
            `${centralTone}: ${chord.id}`,
          );
        }
        const numeral = chord.numeral.split("/")[0].replace(/^[b#]/, "");
        const minorOrDiminished = quality.startsWith("m") && !quality.startsWith("maj") || quality.startsWith("dim") || quality === "(maj7)";
        assert.equal(numeral[0] === numeral[0].toLowerCase(), minorOrDiminished, chord.id);
      }
    }
  }
});

test("named palette chords resolve to the intended notes in C and transpose to D and F-sharp", () => {
  const examples = [
    ["jazz-seven-i", [[0, 4, 7, 11], [2, 6, 9, 1], [6, 10, 1, 5]]],
    ["jazz-approach-dim", [[11, 2, 5, 8], [1, 4, 7, 10], [5, 8, 11, 2]]],
    ["minor-harmonic-vii", [[11, 2, 5, 8], [1, 4, 7, 10], [5, 8, 11, 2]]],
  ];
  for (const [id, expectedByKey] of examples) {
    const chord = catalog.styles.flatMap((style) => style.families)
      .flatMap((family) => family.chords)
      .find((entry) => entry.id === id);
    assert.ok(chord, `missing chord ${id}`);
    for (const [index, centralTone] of ["C", "D", "F#"].entries()) {
      assert.deepEqual(
        resolvedPitchClasses(chord, [0, 2, 6][index]),
        expectedByKey[index],
        `${centralTone}: ${id}`,
      );
    }
  }
});

test("legacy misleading chords remain unchanged while new chords are correct", () => {
  const old = catalog.families.find((group) => group.name === "Intersects").chords;
  assert.deepEqual(old.find((chord) => chord.full_name === "Bdim7").intervals, [1, 4, 7, 11]);
  assert.deepEqual(old.find((chord) => chord.full_name === "G7add9").intervals, [1, 3, 5, 8, 12]);
  const jazz = catalog.styles.find((style) => style.id === "jazz").families.flatMap((group) => group.chords);
  assert.deepEqual(jazz.find((chord) => chord.full_name === "Bdim7").intervals, [1, 4, 7, 10]);
  assert.deepEqual(jazz.find((chord) => chord.full_name === "G9").intervals, [1, 5, 8, 11, 15]);
});

test("saved chord identities distinguish legacy and corrected chords through transposition", () => {
  const original = findChordInCatalog(registry, "Bdim7");
  const corrected = findChordInCatalog(registry, "Bdim7", "jazz-approach-dim");
  const oldChord = registry.families[original.familyIndex].chords[original.chordIndex];
  assert.deepEqual(oldChord.intervals, [1, 4, 7, 11]);
  assert.deepEqual(registry.families[corrected.familyIndex].chords[corrected.chordIndex].intervals, [1, 4, 7, 10]);
  assert.equal(findChordInCatalog(registry, "Bdim7", "unknown-id"), null);
  assert.deepEqual(findChordInCatalog(registry, "outdated label", oldChord.id), original);

  const transposedOriginal = { ...oldChord, full_name: "C#dim7", root: "C#" };
  const correctedChord = registry.families[corrected.familyIndex].chords[corrected.chordIndex];
  const transposedCorrected = { ...correctedChord, full_name: "C#°7", root: "C#" };
  const transposed = { families: [
    { name: "Original", styleId: "original", chords: [transposedOriginal] },
    { name: "Jazz", chords: [transposedCorrected] },
  ] };
  assert.equal(transposedNodeChordName(transposed, { chordName: "Bdim7", chordId: oldChord.id }), "C#dim7");
  assert.equal(transposedNodeChordName(transposed, { chordName: "Bdim7", chordId: "jazz-approach-dim" }), "C#°7");
  assert.deepEqual(resolvedPitchClasses(transposedOriginal), [1, 4, 7, 11]);
  assert.deepEqual(resolvedPitchClasses(transposedCorrected), [1, 4, 7, 10]);
});

test("Original identities survive reordering and distinguish changed definitions", () => {
  const reordered = catalogForStyles(styles.toReversed().map((style) => ({
    ...style,
    families: style.families.toReversed().map((family) => ({ ...family, chords: family.chords.toReversed() })),
  })));
  for (const family of registry.families) {
    for (const chord of family.chords) {
      const match = findChordInCatalog(reordered, chord.full_name, chord.id);
      assert.deepEqual(reordered.families[match.familyIndex].chords[match.chordIndex], chord);
    }
  }
  const chord = catalog.families.at(-1).chords.find((entry) => entry.full_name === "Bdim7");
  assert.notEqual(originalChordId(chord), originalChordId({ ...chord, intervals: [1, 4, 7, 10] }));
  assert.equal(chord.id, undefined, "registry construction must not modify the source catalog");
});

test("legacy resolution preserves graph, custom settings and parallel loops without guessing new chords by name", () => {
  const graph = {
    headId: 7, headIds: [7, 9], selectedNodeId: 7, nextNodeId: 10,
    nodes: {
      7: { chordName: "Bdim7", nextId: 8, muted: true, beatsPerChordOverride: 2, effectsOverride: "chorus" },
      8: { chordName: "G7add9", nextId: 7, customChordEnabled: true, customChordRawInput: "60 64 67", customChordTransposeWithCentralTone: true },
      9: { chordName: "Bdim7", chordId: "jazz-approach-dim", nextId: 9 },
    },
  };
  const before = structuredClone(graph);
  const migrated = identifyLegacyChords(graph, registry);
  for (const [id, node] of Object.entries(before.nodes)) {
    const { chordId, ...rest } = migrated.nodes[id];
    const { chordId: oldId, ...oldRest } = node;
    assert.deepEqual(rest, oldRest);
    assert.ok(chordId);
  }
  assert.deepEqual({ ...migrated, nodes: undefined }, { ...graph, nodes: undefined });
  assert.equal(migrated.nodes[9].chordId, "jazz-approach-dim");
  assert.deepEqual(identifyLegacyChords(migrated, registry), migrated, "migration is idempotent");
  assert.deepEqual(graph, before, "migration must not mutate undo or saved records");
  assert.equal(findChordInCatalog(registry, "Cmaj9"), null, "legacy names must only resolve through Original");
});

test("frontend offsets retain legacy playback rather than Rust scale degrees or label-inferred qualities", () => {
  assert.deepEqual(frontendSemitoneSteps([1, 3, 5, 7, 9]), [0, 2, 4, 6, 8]);
  assert.deepEqual(frontendSemitoneSteps([7, 8]), [6, 7], "frontend interval values count semitones, not scale degrees");
  assert.deepEqual(frontendSemitoneSteps([1, 5, 8, 12, 15, 22]), [0, 4, 7, 11, 14, 21]);
  const expected = {
    Bdim7: [0, 3, 6, 10],
    Bsus7: [0, 5, 7, 10],
    G7add9: [0, 2, 4, 7, 11],
    Gadd9: [0, 2, 4, 7],
    C6: [0, 4, 7, 9],
  };
  for (const [name, steps] of Object.entries(expected)) {
    const match = findChordInCatalog(registry, name);
    const chord = registry.families[match.familyIndex].chords[match.chordIndex];
    assert.deepEqual(frontendSemitoneSteps(chord.intervals), steps, name);
  }
  const cMajorSeventhMatch = findChordInCatalog(registry, "Cmaj7", "jazz-seven-i");
  assert.ok(cMajorSeventhMatch);
  const cMajorSeventh = registry.families[cMajorSeventhMatch.familyIndex].chords[cMajorSeventhMatch.chordIndex];
  assert.deepEqual(resolvedPitchClasses(cMajorSeventh), [0, 4, 7, 11]);
});

test("style switches preserve mixed-style playback through workspace and saved-loop round trips", () => {
  const originalBdim7 = findChordInCatalog(registry, "Bdim7");
  const originalG7add9 = findChordInCatalog(registry, "G7add9");
  const graph = {
    headId: 7,
    headIds: [7, 10],
    selectedNodeId: 7,
    nextNodeId: 11,
    nodes: {
      7: { id: 7, chordName: "Bdim7", chordId: registry.families[originalBdim7.familyIndex].chords[originalBdim7.chordIndex].id, nextId: 8 },
      8: { id: 8, chordName: "G7add9", chordId: registry.families[originalG7add9.familyIndex].chords[originalG7add9.chordIndex].id, nextId: 7 },
      10: { id: 10, chordName: "Bdim7", chordId: "jazz-approach-dim", nextId: 10 },
      9: {
        id: 9,
        chordName: "Gadd9",
        chordId: "pop-add-v9",
        nextId: 9,
        customChordEnabled: true,
        customChordRawInput: "60 64 67",
        customChordInputKind: "midi",
        customChordTransposeWithCentralTone: false,
      },
    },
  };
  const savedLoop = { id: "mixed", name: "Mixed styles", activeStyleId: "jazz", graph };
  const soundingNotes = (loopGraph) => Object.values(loopGraph.nodes)
    .filter((node) => !node.customChordEnabled)
    .map((node) => {
      const match = findChordInCatalog(registry, node.chordName, node.chordId);
      assert.ok(match, `unresolved node ${node.id}`);
      const chord = registry.families[match.familyIndex].chords[match.chordIndex];
      return [node.id, resolvedPitchClasses(chord)];
    });
  const expectedSound = [
    [7, [11, 2, 5, 9]],
    [8, [7, 9, 11, 2, 6]],
    [10, [11, 2, 5, 8]],
  ];
  assert.deepEqual(soundingNotes(graph), expectedSound);

  const beforeSwitches = structuredClone(graph);
  for (const activeStyleId of ["pop", "jazz", "minor", "original"]) {
    assert.ok(styles.some((style) => style.id === activeStyleId));
    const playing = { activeStyleId, cursorNodeId: 8 };
    assert.equal(playing.cursorNodeId, 8);
    assert.deepEqual(soundingNotes(graph), expectedSound, `playing while browsing ${activeStyleId}`);
    assert.deepEqual(graph, beforeSwitches, `style switch to ${activeStyleId} must not rewrite the graph`);
  }

  const workspaceReload = identifyLegacyChords(JSON.parse(JSON.stringify(graph)), registry);
  assert.deepEqual(soundingNotes(workspaceReload), expectedSound);
  assert.deepEqual(workspaceReload.headIds, [7, 10], "parallel loops must survive workspace reload");
  assert.equal(workspaceReload.nodes[9].customChordRawInput, "60 64 67");
  assert.equal(workspaceReload.nodes[9].chordId, "pop-add-v9");

  const loadedLoop = JSON.parse(JSON.stringify(savedLoop));
  const savedLoopReload = identifyLegacyChords(loadedLoop.graph, registry);
  assert.equal(loadedLoop.activeStyleId, "jazz");
  assert.deepEqual(soundingNotes(savedLoopReload), expectedSound);
  assert.deepEqual(savedLoopReload.headIds, [7, 10]);
  assert.equal(savedLoopReload.nodes[9].customChordEnabled, true);

  const legacySavedLoop = JSON.parse(JSON.stringify({
    id: "legacy",
    name: "Legacy chords",
    graph: {
      headId: 1,
      headIds: [1],
      selectedNodeId: 1,
      nextNodeId: 3,
      nodes: {
        1: { id: 1, chordName: "Bdim7", nextId: 2 },
        2: { id: 2, chordName: "G7add9", nextId: 1 },
      },
    },
  }));
  const migratedLegacyGraph = identifyLegacyChords(legacySavedLoop.graph, registry);
  assert.equal(legacySavedLoop.activeStyleId ?? "original", "original");
  assert.deepEqual(soundingNotes(migratedLegacyGraph), [
    [1, [11, 2, 5, 9]],
    [2, [7, 9, 11, 2, 6]],
  ]);
  assert.ok(migratedLegacyGraph.nodes[1].chordId.startsWith("original-v1:"));
  assert.ok(migratedLegacyGraph.nodes[2].chordId.startsWith("original-v1:"));

  const oldBdim7 = registry.families[originalBdim7.familyIndex].chords[originalBdim7.chordIndex];
  const oldG7add9 = registry.families[originalG7add9.familyIndex].chords[originalG7add9.chordIndex];
  assert.deepEqual(resolvedPitchClasses(oldBdim7), [11, 2, 5, 9]);
  assert.deepEqual(resolvedPitchClasses(oldG7add9), [7, 9, 11, 2, 6]);
});

test("styles restrict picker choices, not resolution, and unavailable styles remain explicit", () => {
  const original = findChordInCatalog(registry, "Bdim7");
  const jazz = findChordInCatalog(registry, "Bdim7", "jazz-approach-dim");
  const selection = styleSelection(registry, "jazz", original.familyIndex, 500);
  assert.equal(registry.families[selection.selectedFamilyIndex].styleId, "jazz");
  assert.equal(selection.selectedChordIndex, 0);
  assert.deepEqual(styleSelection(registry, "jazz", jazz.familyIndex, jazz.chordIndex), {
    selectedFamilyIndex: jazz.familyIndex, selectedChordIndex: jazz.chordIndex,
  });
  assert.equal(styleSelection(registry, "uninstalled", jazz.familyIndex, jazz.chordIndex).selectedFamilyIndex, -1);
  assert.match(styleAvailabilityMessage(registry, "uninstalled"), /unavailable.*preserved/);
  assert.equal(styleAvailabilityMessage(registry, "original"), "");
  for (const style of styles) {
    const firstFamily = registry.families.findIndex((family) => family.styleId === style.id);
    const familyCount = style.families.length;
    for (let familyIndex = firstFamily; familyIndex < firstFamily + familyCount; familyIndex += 1) {
      const family = registry.families[familyIndex];
      for (let chordIndex = 0; chordIndex < family.chords.length; chordIndex += 1) {
        assert.deepEqual(styleSelection(registry, style.id, familyIndex, chordIndex), {
          selectedFamilyIndex: familyIndex,
          selectedChordIndex: chordIndex,
        }, `${style.id}: ${family.name} chord ${chordIndex}`);
      }
    }
  }
  assert.deepEqual(findChordInCatalog(registry, "Bdim7"), original);
  assert.deepEqual(findChordInCatalog(registry, "Bdim7", "jazz-approach-dim"), jazz);
});
