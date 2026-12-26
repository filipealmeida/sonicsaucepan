import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const cases = JSON.parse(await readFile(new URL("../../contracts/fixtures/interval_cases.json", import.meta.url), "utf8")).cases;
const catalog = JSON.parse(await readFile(new URL("../../assets/chords/chord_strategy_A1.json", import.meta.url), "utf8"));
const source = await readFile(new URL("../src/chord-catalog.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { catalogForStyles, findChordInCatalog, frontendCatalogMidi, transposeCatalogForCentralTone } =
  await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
const registry = catalogForStyles([{ id: "original", families: catalog.families }, ...catalog.styles]);

test("shared interval cases exercise catalog playback and transposition", () => {
  for (const { name, frontend } of cases) {
    let chord = frontend.chord;
    if (frontend.catalog_name) {
      const original = findChordInCatalog(registry, frontend.catalog_name);
      assert.ok(original, name);
      const transposed = transposeCatalogForCentralTone(registry, frontend.central_tone);
      chord = transposed.families[original.familyIndex].chords[original.chordIndex];
    }
    assert.deepEqual(frontendCatalogMidi(chord), frontend.midi_notes, name);
  }
});

test("rootless catalog entries use offsets instead of guessing from the name", () => {
  assert.deepEqual(frontendCatalogMidi({ full_name: "Cdim7", intervals: [1, 5, 8, 12] }), [60, 64, 67, 71]);
});
