const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const cases = require("./fixtures/interval_cases.json").cases;
const responses = require("./fixtures/v1/interval_resolutions_enveloped.json");
const wasm = require(path.resolve(__dirname, "../target/wasm-contract/ss_wasm.js"));

test("WASM resolve APIs match the v1 interval fixtures", () => {
  assert.equal(cases.length, responses.length);
  for (const [index, { name, rust }] of cases.entries()) {
    const chord = JSON.stringify(rust.chord);
    const expected = responses[index];
    assert.equal(expected.name, name);
    const plain = wasm.resolve_chord_json(chord, rust.central_tone, 4);
    const envelope = wasm.resolve_chord_json_enveloped(chord, rust.central_tone, 4);
    assert.deepEqual(plain.midi_notes, rust.midi_notes, name);
    assert.deepEqual(plain, expected.response.payload.resolved, name);
    assert.deepEqual(envelope, expected.response, name);
  }
});

test("WASM catalog validation uses the Rust catalog schema", () => {
  const json = JSON.stringify({ families: [{ name: "test", chords: [cases[2].rust.chord] }] });
  assert.equal(wasm.validate_chord_catalog(json), undefined);
  assert.deepEqual(wasm.validate_chord_catalog_enveloped(json), {
    api_version: "1.0.0", payload: { family_count: 1 },
  });
  assert.throws(() => wasm.resolve_chord_json('{"full_name":"bad","intervals":[0]}', "C", 4));
});
