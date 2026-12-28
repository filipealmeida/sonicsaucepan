import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import ts from "typescript";

async function loadTypeScriptModule(path, replacements = []) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  let javascript = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [before, after] of replacements) javascript = javascript.replace(before, after);
  return import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
}

const placementUrl = `data:text/javascript;base64,${Buffer.from(ts.transpileModule(
  await readFile(new URL("../src/graph-placement.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText).toString("base64")}`;
const { insertionPositions } = await import(placementUrl);
const { stepGraphForces } = await loadTypeScriptModule("../src/graph-forces.ts", [
  ['"./graph-placement"', JSON.stringify(placementUrl)],
]);

function graph(nodeCount, parallelLoops = false) {
  const loopSizes = parallelLoops ? [Math.floor(nodeCount / 2), nodeCount - Math.floor(nodeCount / 2)] : [nodeCount];
  const nodes = [];
  const offsets = {};
  const radii = {};
  let id = 0;
  loopSizes.forEach((size, loopIndex) => {
    const centerX = loopIndex * 700;
    for (let index = 0; index < size; index++) {
      const nodeId = id++;
      nodes.push({ id: nodeId, nextId: nodeId + 1 });
      offsets[nodeId] = {
        x: centerX + 220 * Math.cos(index * Math.PI * 2 / size),
        y: 220 * Math.sin(index * Math.PI * 2 / size),
      };
      radii[nodeId] = 50;
    }
    nodes[nodes.length - 1].nextId = id - size;
  });
  return { nodes, offsets, radii };
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    medianMs: Number(sorted[Math.floor(sorted.length / 2)].toFixed(3)),
    p95Ms: Number(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)].toFixed(3)),
    samples: samples.length,
  };
}

function time(operation, sampleCount, warmupCount = 3) {
  for (let index = 0; index < warmupCount; index++) operation()();
  const samples = [];
  for (let index = 0; index < sampleCount; index++) {
    const run = operation();
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return summarize(samples);
}

const results = [];
for (const nodeCount of [8, 32, 128]) {
  for (const parallelLoops of [false, true]) {
    const layout = graph(nodeCount, parallelLoops);
    const edgeCount = layout.nodes.filter((node) => node.id !== node.nextId).length;
    results.push({
      operation: "force-frame",
      nodes: nodeCount,
      loops: parallelLoops ? 2 : 1,
      ...time(() => {
        const offsets = structuredClone(layout.offsets);
        const velocities = {};
        return () => stepGraphForces(layout.nodes, offsets, velocities, 190, layout.radii, null);
      }, nodeCount === 128 ? 7 : 15),
      work: {
        nodePairForceChecks: nodeCount * (nodeCount - 1) / 2,
        edgeNodeForceChecks: edgeCount * Math.max(0, nodeCount - 2),
        interferenceNodePairsPerScan: nodeCount * (nodeCount - 1) / 2,
        interferenceEdgeNodeChecksPerScan: edgeCount * Math.max(0, nodeCount - 2),
        interferenceEdgePairsPerScan: edgeCount * Math.max(0, edgeCount - 3) / 2,
        maxInterferenceScans: 1 + nodeCount * 7,
      },
    });

    results.push({
      operation: "insertion-placement",
      nodes: nodeCount,
      loops: parallelLoops ? 2 : 1,
      ...time(() => () => insertionPositions(layout.nodes, layout.offsets, 0, nodeCount, 160), 9),
      work: {
        candidateEvaluations: 3 * 10 * 32,
        candidateNodeChecks: 3 * 10 * 32 * nodeCount,
        candidateEdgeChecks: 3 * 10 * 32 * edgeCount,
      },
    });
  }
}

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  note: "Force checks are per frame; maxInterferenceScans is a worst-case bound. Insertion candidate counts are exact for the fixed candidate grid.",
  results,
}, null, 2));
