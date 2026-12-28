# Graph performance baseline

Run `node frontend/scripts/bench-graph-performance.mjs` to repeat these
measurements. The benchmark reports medians and p95 from warmed, individual
operations; fixture construction is outside the timed interval. It uses
deterministic single-loop and two-parallel-loop layouts with 8, 32, and 128
nodes. These local wall-clock observations are not unit-test thresholds or
performance guarantees.

Measured on Node.js 20.16.0:

| Nodes | Loops | Force frame median / p95 (ms) | Insertion median / p95 (ms) |
| ---: | ---: | ---: | ---: |
| 8 | 1 | 0.118 / 0.931 | 2.289 / 3.075 |
| 8 | 2 | 0.092 / 0.115 | 2.296 / 2.874 |
| 32 | 1 | 0.352 / 0.571 | 4.875 / 5.457 |
| 32 | 2 | 0.057 / 0.067 | 3.535 / 3.713 |
| 128 | 1 | 1.029 / 6.181 | 14.272 / 14.712 |
| 128 | 2 | 0.891 / 1.234 | 14.371 / 15.731 |

The force frame performs `N(N-1)/2` pair-force checks and `E(N-2)` edge/node
force checks (`E` is the number of non-self edges). Each collision scan checks
up to `N(N-1)/2` node pairs, `E(N-2)` edge/node clearances, and `E(E-3)/2`
non-adjacent edge pairs for these cycle fixtures. The initial scan is always
performed; the implementation permits up to `1 + 7N` scans when collision
protection needs to backtrack. This upper bound is not the measured scan count.

Insertion evaluates exactly 960 candidate positions. Its scoring pass checks
each candidate against all existing nodes and non-self edges: at 8, 32, and 128
nodes this is respectively 7,680, 30,720, and 122,880 candidate/node checks,
and the same number of candidate/edge checks for these cycles.

The dominant measured cost is insertion's fixed-grid scoring, rather than a
force frame. Even the 128-node insertion is below one 60 Hz frame interval on
this run, so these results do not warrant an algorithm change, spatial index,
cache, or maximum-size policy. The existing insertion and collision tests
continue to cover loop isolation, placement, and force-layout collision
protection.
