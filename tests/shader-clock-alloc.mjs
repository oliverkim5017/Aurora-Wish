import assert from 'node:assert/strict';
import { PerformanceObserver } from 'node:perf_hooks';
import { createShaderClock, updateShaderClock } from '../web/js/engine.js';

if (typeof global.gc !== 'function') {
  throw new Error('shader clock allocation guard requires global.gc; run with --expose-gc');
}

const WARMUP_UPDATES = 100_000;
const WARMUP_BATCH_SIZE = 1_000;
const MEASURED_UPDATES = 1_000_000;
const MAX_HEAP_DELTA_BYTES = 64 * 1024;

function runUpdates(out, start, count) {
  let last;
  for (let i = 0; i < count; i++) {
    last = updateShaderClock((start + i) / 75, out);
  }
  return last;
}

const out = createShaderClock();
// Warm the helper through bounded calls so V8 does not optimize the harness
// loop itself during the measured call and pollute the GC/heap measurements.
for (let start = 0; start < WARMUP_UPDATES; start += WARMUP_BATCH_SIZE) {
  runUpdates(out, start, WARMUP_BATCH_SIZE);
}

global.gc();
await new Promise((r) => setTimeout(r, 20));

let gcEntries = 0;
const obs = new PerformanceObserver((list) => { gcEntries += list.getEntries().length; });
obs.observe({ entryTypes: ['gc'] });

const before = process.memoryUsage().heapUsed;
const started = performance.now();
const ret = runUpdates(out, 100000, MEASURED_UPDATES);
const elapsedMs = performance.now() - started;
await new Promise((r) => setTimeout(r, 20));
obs.disconnect();
const after = process.memoryUsage().heapUsed;

const heapDelta = after - before;
const nsPerUpdate = (elapsedMs * 1e6) / MEASURED_UPDATES;
const clockFields = [
  'frame',
  'particleTwinkleA',
  'particleTwinkleB',
  'starTwinkleA',
  'starTwinkleB',
  'starPhase',
  'slowA',
  'slowB',
  'wave0A',
  'wave0B',
  'wave1A',
  'wave1B',
  'wave2A',
  'wave2B',
  'wave3',
  'driftTimeA',
  'driftTimeB',
  'driftBlend',
];

console.log(
  `elapsedMs=${elapsedMs.toFixed(2)} nsPerUpdate=${nsPerUpdate.toFixed(2)} ` +
  `gcEntries=${gcEntries} heapDeltaBytes=${heapDelta}`
);

assert.equal(ret, out, 'updateShaderClock must return the same clock object');
assert.equal(gcEntries, 0, `expected no GC entries during measured updates, got ${gcEntries}`);
assert.ok(heapDelta <= MAX_HEAP_DELTA_BYTES, `heap delta ${heapDelta} bytes exceeded ${MAX_HEAP_DELTA_BYTES} bytes`);
for (const field of clockFields) {
  assert.ok(Number.isFinite(out[field]), `${field} must be finite, got ${out[field]}`);
}
assert.ok(out.driftTimeA >= 0 && out.driftTimeA <= 28830, `driftTimeA out of bounds: ${out.driftTimeA}`);
assert.ok(out.driftTimeB >= 0 && out.driftTimeB <= 30, `driftTimeB out of bounds: ${out.driftTimeB}`);
assert.ok(out.driftBlend >= 0 && out.driftBlend <= 1, `driftBlend out of bounds: ${out.driftBlend}`);
