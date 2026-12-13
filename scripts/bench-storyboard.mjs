// Times the storyboard decoder on a made-up storyboard (the one the decoder tests use, at a size
// of choice) and reports, for each run, the wall time, the time spent collecting garbage and an
// estimate of the memory allocated, then the median of the runs. The first run of a process is
// also the coldest, as when a project opens, so it is reported on its own too.
//
//   node --expose-gc scripts/bench-storyboard.mjs [--lines 700000] [--runs 7] [--seed 1]
//
// Node runs the TypeScript sources directly (type stripping), so nothing is built first.
import { GCProfiler } from 'node:v8';
import { parseArgs } from 'node:util';
import { decodeStoryboard } from '../packages/core/src/storyboard/decode.ts';
import { syntheticStoryboard } from '../packages/core/test/storyboard-synthetic.ts';

const { values } = parseArgs({
  options: {
    lines: { type: 'string', default: '700000' },
    runs: { type: 'string', default: '7' },
    seed: { type: 'string', default: '1' },
  },
});
const lines = Number(values.lines);
const runs = Number(values.runs);
const gc = globalThis.gc;
if (typeof gc !== 'function') {
  console.error('Run with node --expose-gc so that each run starts from a collected heap.');
  process.exit(1);
}

const text = syntheticStoryboard({ lines, seed: Number(values.seed) });
console.log(`${lines} lines, ${(text.length / 1048576).toFixed(1)} MiB of text, ${runs} runs`);

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * The bytes allocated during a run, from the heap before and after each collection: what grew
 * between one collection's end and the next one's start, and after the last one.
 */
function allocated(statistics, usedBefore, usedAfter) {
  let total = 0;
  let used = usedBefore;
  for (const entry of statistics) {
    total += entry.beforeGC.heapStatistics.usedHeapSize - used;
    used = entry.afterGC.heapStatistics.usedHeapSize;
  }
  return total + usedAfter - used;
}

const results = [];
for (let run = 0; run < runs; run++) {
  gc();
  const usedBefore = process.memoryUsage().heapUsed;
  const profiler = new GCProfiler();
  profiler.start();
  const start = performance.now();
  const storyboard = decodeStoryboard(null, text);
  const wall = performance.now() - start;
  const usedAfter = process.memoryUsage().heapUsed;
  const { statistics } = profiler.stop();
  // `cost` is in microseconds.
  const gcTime = statistics.reduce((sum, entry) => sum + entry.cost, 0) / 1000;
  const bytes = allocated(statistics, usedBefore, usedAfter);
  results.push({ wall, gcTime, bytes, collections: statistics.length });
  console.log(
    `run ${run + 1}: ${wall.toFixed(0)} ms, gc ${gcTime.toFixed(0)} ms (${((100 * gcTime) / wall).toFixed(0)} %, ${statistics.length} collections), ~${(bytes / 1048576).toFixed(0)} MiB allocated, ${storyboard.objects.length} objects`,
  );
}

const wall = median(results.map((result) => result.wall));
const gcTime = median(results.map((result) => result.gcTime));
const share = median(results.map((result) => result.gcTime / result.wall));
const bytes = median(results.map((result) => result.bytes));
console.log(
  `median: ${wall.toFixed(0)} ms, gc ${gcTime.toFixed(0)} ms (${(100 * share).toFixed(0)} %), ~${(bytes / 1048576).toFixed(0)} MiB allocated`,
);
console.log(
  `first run: ${results[0].wall.toFixed(0)} ms, gc ${results[0].gcTime.toFixed(0)} ms (${((100 * results[0].gcTime) / results[0].wall).toFixed(0)} %)`,
);
