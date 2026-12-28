# Shader Clock Long-Uptime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the prototype shader clock with a zero-allocation bounded clock for both periodic phases and non-periodic noise drift, and lock the behavior down with unit, allocation, GPU-contract, visual, and cadence checks.

**Architecture:** JavaScript double precision owns every rate multiplication. A single preallocated scalar object receives all per-frame values. Periodic terms become bounded phases; slow noise uses a stateless generated-local drift time with a 30-second smoothstep crossfade between two generations. The shader only samples bounded drift fields and mixes them during that fade.

**Tech Stack:** Browser ES modules, WebGL2 / GLSL ES 3.00, Node.js 22 `node:test`, zero-dependency Chrome DevTools Protocol harness (`tests/cdp.mjs`), Node `PerformanceObserver`.

**Spec:** `docs/superpowers/specs/2026-12-28-shader-clock-long-uptime-design.md`

## Global Constraints

- No new runtime or development dependencies. Node.js 22 is the test runtime; Chrome/Edge is the existing browser-test engine.
- `AuroraEngine.time` remains a JS double and is never reset or modulo-reduced. Only uploaded shader values are bounded.
- `DRIFT_EPOCH_SECONDS = 28800` seconds and `DRIFT_FADE_SECONDS = 30` seconds; do not silently change either value.
- `updateShaderClock(time, out)` performs only scalar writes and returns the same `out` object. No per-call object, array, closure, template, or string construction.
- New sky uniforms are named `uDriftTimeA`, `uDriftTimeB`, `uDriftBlend`; `uTime` is removed from every production shader. The composite shader is unchanged.
- Preserve four formations, particle counts, pointer/glow/gust/reduced-motion behavior, and all existing tests. No visual redesign.
- Do not commit, publish, deploy, stop/replace the running installed application, or modify anything outside the working tree. No task step commits.

## Review Focus

1. Arbitrary time jumps / sleep-resume: a direct update at 30 days or another large double must recover statelessly, stay in `[0, P+F]` for drift, and never throw or produce `NaN`. Covered by Task 1 schedule/jump tests.
2. Fade direction and endpoints: reversing or swapping old/new fields could compile and look continuous at the midpoint. Covered by Task 3's attached-GLSL mix assertions and pixel checks at the fade start and reset.
3. Float32 rounding at boundaries: the uploaded A/B/blend triple is piecewise, so near-reset rendered continuity must be proven from pixels, not asserted as raw scalar continuity. Covered by Task 3's boundary-frame thresholds.
4. First-run look regression: moving constants into JavaScript and refactoring the aurora noise helper must not alter fresh-run appearance. Covered by Task 1 fresh-value tests, `star-test`, `smoke`, and the Task 4 screenshot inspection.
5. Real driver cost: the fade branch may compile but still drop frames. Covered by Task 3 compiling real programs and measuring actual `requestAnimationFrame` cadence in steady and fade states on the named hardware.

---

### Task 1: Preallocated Scalar Clock and Allocation Guard

**Files:**
- Modify: `web/js/engine.js:4-49`
- Replace: `tests/shader-clock.test.mjs`
- Create: `tests/shader-clock-alloc.mjs`
- Modify: `package.json:5-11`

**Interfaces:**
- Consumes: existing module constant `TAU` in `web/js/engine.js`.
- Produces:
  - `export const DRIFT_EPOCH_SECONDS = 28800`
  - `export const DRIFT_FADE_SECONDS = 30`
  - `export function createShaderClock() -> ClockState`
  - `export function updateShaderClock(time, out) -> out` (same object)
  - `ClockState` scalar fields, all numeric and initially `0`: `frame`, `particleTwinkleA`, `particleTwinkleB`, `starTwinkleA`, `starTwinkleB`, `starPhase`, `slowA`, `slowB`, `wave0A`, `wave0B`, `wave1A`, `wave1B`, `wave2A`, `wave2B`, `wave3`, `driftTimeA`, `driftTimeB`, `driftBlend`.
- Temporary compatibility: keep the old `shaderClock(time)` and `AURORA_SPEEDS` in place during this task so the prototype runtime still works; Task 2 removes them.

- [ ] **Step 1: Rewrite the clock tests for the new API.**

  Import `createShaderClock`, `updateShaderClock`, `DRIFT_EPOCH_SECONDS`, `DRIFT_FADE_SECONDS`. Keep the independent expected-rate table from the existing test; do not compute expectations by calling the production updater. Use `const P = DRIFT_EPOCH_SECONDS, F = DRIFT_FADE_SECONDS, DT = 1 / 75;` after asserting `P === 28800` and `F === 30`.

  Tests and exact checks:

  - `'fresh shader clock matches original formulas and drift identity'`: create one object, call `updateShaderClock(1.25, out)`, assert it returns `out` by identity. At `t = 1.25`:

    | field | expected |
    |---|---|
    | `frame` | `0.25` |
    | `particleTwinkleA/B` | `0.8125`, `2.875` |
    | `starTwinkleA/B` | `0.6875`, `2.375` |
    | `starPhase` | `0.4625` |
    | `slowA/B` | `0.25`, `0.2` |
    | `wave0A/B` | `0.13125`, `0.18125` |
    | `wave1A/B` | `0.102375`, `0.141375` |
    | `wave2A/B` | `0.15225`, `0.21025` |
    | `wave3` | `0.0875` |
    | `driftTimeA/B`, `driftBlend` | `1.25`, `0`, `0` |

  - `'periodic phases stay bounded and advance every frame at long uptime'`: for each `t` in `[240480.3, 262145.1, 2592000.7]`, update one object at `t`, copy scalar values to locals, update again at `t + DT`, and compare against `wrap(t * rate)` independently. Rates are `0.65`, `2.3`, `0.55`, `1.9`, `0.37`, `0.20`, `0.16`, `0.105`, `0.145`, `0.105*0.78`, `0.145*0.78`, `0.105*1.16`, `0.145*1.16`, `0.070` for the channels in `ClockState` order after `frame`. Every phase must satisfy `0 <= value < TAU`. For non-frame channels compare the signed wrapped delta `turn(next - from)` to `rate * DT` within `1e-9`; frame equals `(t + DT) - Math.floor(t + DT)`.

  - `'drift clock stays local and crossfades through the first and later generations'`: using one object, assert these exact states with tolerance `1e-9`:

    | time `t` | `driftTimeA` | `driftTimeB` | `driftBlend` |
    |---|---|---|---|
    | `1.25` | `1.25` | `0` | `0` |
    | `P - F - 1` | `P - F - 1` | `0` | `0` |
    | `P - F` | `P - F` | `0` | `0` |
    | `P - F + F/2` | `P - F + F/2` | `F/2` | `0.5` |
    | `P - F + F*0.9` | `P - F + F*0.9` | `F*0.9` | `x*x*(3-2*x)`, `x=0.9` |
    | `P` | `F` | `0` | `0` |
    | `1.5*P` | `F + 0.5*P` | `0` | `0` |
    | `2*P - F` | `P` | `0` | `0` |
    | `2*P - F + F/2` | `P + F/2` | `F/2` | `0.5` |
    | `2*P` | `F` | `0` | `0` |
    | `30*86400` | `F` | `0` | `0` |
    | `30*86400 + P - F + F/2` | `P + F/2` | `F/2` | `0.5` |

    In the half-open fade `[P-F, P)`, sample `x = 0, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99`, call `t = P-F+F*x`, and assert `driftTimeA === t`, `driftTimeB === F*x`, `driftBlend === x*x*(3-2*x)`, with blend strictly increasing as `x` increases. Repeat for the later fade based at `2*P - F` with `driftTimeA === P + F*x`. Assert `0 <= driftTimeA <= P+F`, `0 <= driftTimeB <= F`, `0 <= driftBlend <= 1` for every sampled time, including direct jumps from `1.25` to `30*86400 + P - F + F/2` on the same object; compare that jump result to a freshly created object.

- [ ] **Step 2: Run the new unit test and confirm the expected red failure.**

  Run: `node --test tests/shader-clock.test.mjs`
  Expected: FAIL because `createShaderClock` / `updateShaderClock` are not exported yet.

- [ ] **Step 3: Add the new clock API in `web/js/engine.js`.**

  Add the two exported constants and a module-level `wrapPhase(radians)` helper (not a closure created inside the updater). Keep the old prototype function for now.

  `createShaderClock()` returns a plain object literal with every field listed in Interfaces initialized to `0`.

  `updateShaderClock(time, out)` writes scalar fields only:
  - `frame = time - Math.floor(time)`.
  - Periodic fields use `wrapPhase(time * rate)` with the exact rates in the test table. Define fixed module-level rate values or write the literals directly; do not use `.map`, arrays, closures, template strings, or `Object.assign` inside the updater.
  - Drift algorithm, exactly matching Spec §4.1:

    ```
    k = Math.floor(time / DRIFT_EPOCH_SECONDS)
    r = time - k * DRIFT_EPOCH_SECONDS
    local = (k === 0) ? r : DRIFT_FADE_SECONDS + r
    out.driftTimeA = local
    if (r >= DRIFT_EPOCH_SECONDS - DRIFT_FADE_SECONDS):
        b = r - (DRIFT_EPOCH_SECONDS - DRIFT_FADE_SECONDS)
        x = b / DRIFT_FADE_SECONDS
        out.driftTimeB = b
        out.driftBlend = x * x * (3 - 2 * x)
    else:
        out.driftTimeB = 0
        out.driftBlend = 0
    return out
    ```

- [ ] **Step 4: Run the unit tests and confirm green.**

  Run: `node --test tests/shader-clock.test.mjs`
  Expected: PASS, all new clock tests pass.

- [ ] **Step 5: Add and run the heap/GC allocation guard.**

  Create `tests/shader-clock-alloc.mjs` as a standalone Node script (no test framework):
  - Require `typeof global.gc === 'function'`, otherwise fail with a message to run with `--expose-gc`.
  - Warm up with 100,000 updates on one object, then `global.gc()` and yield with `await new Promise((r) => setTimeout(r, 20))` so the forced collection settles before observation.
  - Attach `const obs = new PerformanceObserver((list) => { gcEntries += list.getEntries().length; }); obs.observe({ entryTypes: ['gc'] });` after that yield. Record `heapUsed` immediately before the measured loop.
  - Execute exactly 1,000,000 consecutive `updateShaderClock((100000 + i) / 75, out)` calls, retaining the returned reference in a local; then `await new Promise((r) => setTimeout(r, 20))`, disconnect the observer, read `heapUsed` again.
  - Assert `ret === out`, `gcEntries === 0`, and `after - before <= 64 * 1024`. Assert every clock field is finite and drift values satisfy `0 <= A <= 28830`, `0 <= B <= 30`, `0 <= blend <= 1`. Print elapsed milliseconds, nanoseconds/update, GC entry count, and heap delta.
  - Add to `package.json` scripts: `"clock-alloc-test": "node --expose-gc tests/shader-clock-alloc.mjs"`.

  Run: `npm run clock-alloc-test`
  Expected: PASS with `gcEntries=0`, heap delta at most 64 KiB, and finite bounded output.

- [ ] **Step 6: Source review for the zero-allocation rule.**

  Inspect the final `updateShaderClock` and `wrapPhase` bodies: only numeric locals, arithmetic, `if`, property writes to `out`, and `return out`. If any literal object/array, inner function, template string, or string operation appears, remove it and rerun Step 4 and Step 5. Do not commit.

---

### Task 2: Bounded-Drift Shaders and Engine Wiring

**Files:**
- Modify: `web/js/engine.js` (`SKY_FS`, `_initGL`, constructor, `_render`, remove old clock)
- Modify: `tests/star-halo.test.mjs:24-26`

**Interfaces:**
- Consumes: `createShaderClock`, `updateShaderClock` from Task 1.
- Produces: a sky program with uniforms `uTwinkle`, `uStarPhase`, `uSlow`, `uWaveA`, `uWaveB`, `uWaveC`, `uWave3`, `uFramePhase`, `uDriftTimeA`, `uDriftTimeB`, `uDriftBlend` and no `uTime`; one `AuroraEngine._clock` instance; an `_render()` that uploads only scalar clock fields. The particle program keeps `uTwinkle`. The composite program stays untouched and has no clock uniform.
- The GLSL lines below pin the names and operand order that Task 3 asserts against the attached source.

- [ ] **Step 1: Update the star test's extraction boundary.**

  In `tests/star-halo.test.mjs`, change `const end = fsSource.indexOf('float auroraBand');` to `const end = fsSource.indexOf('float auroraDetail');` because a non-star helper will be inserted before `auroraBand`. No other star-test change.

- [ ] **Step 2: Modify `SKY_FS` in `web/js/engine.js`.**

  Replace `uniform float uTime;` with:

  ```glsl
  uniform float uDriftTimeA;
  uniform float uDriftTimeB;
  uniform float uDriftBlend;
  ```

  Insert this helper immediately before `auroraBand` (so it is outside the star-test slice):

  ```glsl
  vec2 auroraDetail(float x, float seed, float speed, float driftTime) {
  float curtain = fbm(vec2(x * 7.5 + driftTime * 0.14 * speed + seed, seed * 3.1 + driftTime * 0.035));
  float fine = noise(vec2(x * 31.0 + driftTime * 0.25 * speed + seed * 2.0, seed * 5.0));
  return vec2(curtain, fine);
  }
  ```

  Change `auroraBand` to drop its `float driftTime` parameter. Replace its two noise lines with:

  ```glsl
  vec2 detail = auroraDetail(x, seed, speed, uDriftTimeA);
  if (uDriftBlend > 0.0) {
  detail = mix(detail, auroraDetail(x, seed, speed, uDriftTimeB), uDriftBlend);
  }
  float curtain = detail.x;
  float fine = detail.y;
  ```

  In `main()`, remove `float t = uTime;`, `float slowly = t * 0.20;`, the `t` argument from all three `auroraBand(...)` calls, and the raw-time noise expressions. Use exactly these fields:

  ```glsl
  float n1 = fbm(vec2(q.x * 3.0 + 2.4, q.y * 7.5 + 1.2 + uDriftTimeA * 0.006));
  if (uDriftBlend > 0.0) {
  float n1New = fbm(vec2(q.x * 3.0 + 2.4, q.y * 7.5 + 1.2 + uDriftTimeB * 0.006));
  n1 = mix(n1, n1New, uDriftBlend);
  }
  ```

  ```glsl
  float cloud = fbm(vec2(q.x * 2.3 + uDriftTimeA * 0.20 * 0.3, q.y * 4.8 - 0.1));
  if (uDriftBlend > 0.0) {
  float cloudNew = fbm(vec2(q.x * 2.3 + uDriftTimeB * 0.20 * 0.3, q.y * 4.8 - 0.1));
  cloud = mix(cloud, cloudNew, uDriftBlend);
  }
  ```

  Use `cloud` instead of the removed lower-cloud `fbm(...)` expression in the existing `col += vec3(0.06, 0.20, 0.34) * ...` line. Keep the periodic sine, palette, star, and grain uniform expressions unchanged. No bare time variable or `uTime` may remain in `SKY_FS`.

- [ ] **Step 3: Wire the preallocated clock into `AuroraEngine`.**

  - Delete `AURORA_SPEEDS` and the prototype-returning `export function shaderClock(time)` only after the new API is in place; no production or test reference to `shaderClock` remains.
  - In `_initGL`, replace `'uTime'` in the sky uniform list with `'uDriftTimeA', 'uDriftTimeB', 'uDriftBlend'`; leave the particle and composite lists unchanged.
  - In the constructor, after `_initState()` and before scheduling animation, set `this._clock = createShaderClock();`. This is the only clock allocation.
  - In `_render`, replace `const clock = shaderClock(this.time);` with `const clock = updateShaderClock(this.time, this._clock);`. Upload scalar fields directly:

    ```js
    gl.uniform2f(this.part.uniforms.uTwinkle, clock.particleTwinkleA, clock.particleTwinkleB);
    ```

    ```js
    gl.uniform2f(this.sky.uniforms.uTwinkle, clock.starTwinkleA, clock.starTwinkleB);
    gl.uniform1f(this.sky.uniforms.uStarPhase, clock.starPhase);
    gl.uniform2f(this.sky.uniforms.uSlow, clock.slowA, clock.slowB);
    gl.uniform2f(this.sky.uniforms.uWaveA, clock.wave0A, clock.wave0B);
    gl.uniform2f(this.sky.uniforms.uWaveB, clock.wave1A, clock.wave1B);
    gl.uniform2f(this.sky.uniforms.uWaveC, clock.wave2A, clock.wave2B);
    gl.uniform1f(this.sky.uniforms.uWave3, clock.wave3);
    gl.uniform1f(this.sky.uniforms.uFramePhase, clock.frame);
    gl.uniform1f(this.sky.uniforms.uDriftTimeA, clock.driftTimeA);
    gl.uniform1f(this.sky.uniforms.uDriftTimeB, clock.driftTimeB);
    gl.uniform1f(this.sky.uniforms.uDriftBlend, clock.driftBlend);
    ```

  - Delete the old `gl.uniform1f(this.sky.uniforms.uTime, this.time);` upload. Do not add clock fields or arrays to `_render`; do not touch composite uploads.

- [ ] **Step 4: Run the shader and smoke checks.**

  Run: `node --test tests/shader-clock.test.mjs`
  Expected: PASS.

  Run: `npm run star-test`
  Expected: PASS, including the updated extraction boundary and the sky shader compiling from the real page.

  Run: `npm run smoke`
  Expected: PASS with zero page/console errors; note the printed fps for the final Task 4 evidence. No commit.

---

### Task 3: GPU Contract, Fade Endpoint Pixels, and Real Cadence

**Files:**
- Create: `tests/shader-clock-gpu.test.mjs`
- Modify: `package.json` scripts (add `"clock-gpu-test": "node tests/shader-clock-gpu.test.mjs"`)

**Interfaces:**
- Consumes: the real page's `window.__engine`, `AuroraEngine.sky/part/comp`, the `tests/cdp.mjs` helpers (`launchChrome`, `startStaticServer`, `waitFor`), and the constants/rates from the design. This test must calculate expected periodic values itself with literal rates, not call `updateShaderClock`.
- Produces: one self-contained headless-Chrome acceptance script printing steady/fade cadence plus contract results, failing with non-zero exit on any assertion failure.

- [ ] **Step 1: Create the browser test skeleton.**

  Use `launchChrome()` defaults (`1920x1080`, DPR 1), `startStaticServer(WEB)`, attach the same `Runtime.exceptionThrown`, `Runtime.consoleAPICalled` error type, and `Log.entryAdded` error-level collectors as `browser-smoke.mjs`, navigate to `${server.url}/index.html?mode=standalone&hint=0`, and wait for `document.body.dataset.ready === 'true' && !!window.__engine`. Always close session and server in `finally`. Print pass/fail diagnostics and set exit code 1 on failure.

- [ ] **Step 2: Add GPU cadence sampling before freezing the loop.**

  In page context define a helper that resolves after `n` animation frames and one that measures `n` intervals from `requestAnimationFrame` timestamps without keeping an array (sum deltas / count). Use `const P = 28800, F = 30, DT = 1 / 75;`.

  1. Set `engine.time = 30 * 86400`; wait 60 animation frames; sample 240 intervals. Assert mean <= `14.0` ms and all sampled deltas finite. Record the mean.
  2. Set `engine.time = 30 * 86400 + P - F + F / 2`; wait 10 frames; sample 120 intervals. All sampling remains inside the 30-second fade. Assert mean <= `14.0` ms. Record the mean.
  3. Assert page/console error arrays are empty and `gl.getError() === gl.NO_ERROR` at this checkpoint.

  On the named hardware in the spec this is acceptance. If hardware differs, print both means as non-acceptance diagnostics and do not silently alter thresholds.

- [ ] **Step 3: Freeze, inspect attached shaders, and assert fade wiring.**

  In one page evaluation: `cancelAnimationFrame(engine.rafId);`, collect all sources with `gl.getAttachedShaders(program).map((s) => gl.getShaderSource(s))` for `sky`, `part`, and `comp`. Collapse whitespace in each source with `replace(/\s+/g, ' ').trim()`.

  Assertions:
  - No source contains the identifier `uTime` (use `/\buTime\b/`).
  - Let `skySrc` be the normalized fragment source containing `auroraDetail`. Assert it includes these exact substrings:
    - `detail = mix(detail, auroraDetail(x, seed, speed, uDriftTimeB), uDriftBlend);`
    - `float n1New = fbm(vec2(q.x * 3.0 + 2.4, q.y * 7.5 + 1.2 + uDriftTimeB * 0.006));`
    - `n1 = mix(n1, n1New, uDriftBlend);`
    - `float cloudNew = fbm(vec2(q.x * 2.3 + uDriftTimeB * 0.20 * 0.3, q.y * 4.8 - 0.1));`
    - `cloud = mix(cloud, cloudNew, uDriftBlend);`
  - No numeric literal multiplies any single-rate wrapped uniform. Apply a regex to the original (or normalized) sources that rejects `uTwinkle`, `uStarPhase`, `uSlow`, `uWaveA`, `uWaveB`, `uWaveC`, or `uWave3` immediately multiplied by a numeric literal in either operand order (member suffixes `.x/.y` allowed). `uFramePhase * 113.0` is the only allowed numeric coefficient on `uFramePhase`; do not include `uFramePhase` in the rejected set.
  - `gl.getUniformLocation(engine.comp.prog, 'uFramePhase') === null` and the same for `uTime`; do not require composite clock uniforms.

- [ ] **Step 4: Read back every surviving uniform with independent expectations.**

  Write a page helper `expected(t)` using literal rates and a local `wrap(x)` (non-negative remainder modulo `TAU`), plus the drift table:
  - At `t = 30 * 86400`: drift `A = F`, `B = 0`, `blend = 0`; periodic values are `wrap(t * rate)` with the exact rates from Task 1.
  - At `t = 30 * 86400 + P - F + F/2`: drift `A = P + F/2` (`28815`), `B = F/2` (`15`), `blend = 0.5`; periodic values use the same rates at that `t`.

  For each of those two times: set `engine.time = t; engine._render(); gl.finish();` then read with `gl.getUniform(program, program.uniforms[name])` (or `gl.getUniformLocation(program.prog, ...)` as a sanity check):
  - Particle program `uTwinkle` -> `[particleTwinkleA, particleTwinkleB]`.
  - Sky `uTwinkle` -> `[starTwinkleA, starTwinkleB]`.
  - Sky scalar `uStarPhase`; sky vec2 `uSlow`, `uWaveA`, `uWaveB`, `uWaveC`; sky scalars `uWave3`, `uFramePhase`, `uDriftTimeA`, `uDriftTimeB`, `uDriftBlend`.
  - Assert each readback equals the independently computed value within float32 tolerance `2e-3` absolute (skip no channel). Also assert every value is finite and drift values are within `[0, P+F]`, `[0, F]`, `[0,1]`.

  `gl.getUniform` for a vec2 returns a `Float32Array` (or array-like); compare indices `[0]` and `[1]`.

- [ ] **Step 5: Render and compare boundary frames using real pixels.**

  Keep the loop canceled. Define page helper `frameAt(t)` that sets `engine.time = t`, calls `engine._render(); gl.finish();`, reads `gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)`, and returns a summary or keeps buffers only long enough to compute differences.

  Compute `meanAbs(a, b)` over RGB channels only, normalized to `[0,1]`: `sum(abs(a[i]-b[i]) for RGB indices) / (pixelCount * 3 * 255)`.

  For boundary `B = P - F` (first fade start) and boundary `B = P` (first reset), render at `B - 2*DT`, `B - DT`, `B`, and `B + DT`:
  - `control = meanAbs(frame(B - 2*DT), frame(B - DT))`
  - `boundary = meanAbs(frame(B - DT), frame(B))`
  - Assert `boundary <= 2 * control + 0.05 / 255` for both boundaries.
  - Assert the `B + DT` frame was produced without GL/page errors (its buffer may be released).

  These checks fail if old/new are swapped or the fade direction is reversed, because the boundary frame jumps to the other generation instead of matching its predecessor. Release pixel buffers between boundaries.

- [ ] **Step 6: Run the GPU contract test and package script.**

  Add `"clock-gpu-test": "node tests/shader-clock-gpu.test.mjs"` to `package.json`. Run:

  `npm run clock-gpu-test`
  Expected: exit 0; contract and boundary assertions pass; printed steady and fade mean rAF intervals are each `<= 14.0` ms on the named hardware; zero page/console/GL errors. If a readback/static assertion fails, fix `web/js/engine.js` or this test only when the design constant is wrong in the test; never weaken the threshold or remove a channel. No commit.

---

### Task 4: Full Acceptance Sweep and Review Handoff

**Files:**
- No new production edits expected. Reopen only files implicated by a failure.

**Interfaces:**
- Consumes: all tasks above.
- Produces: a verified working tree with evidence for design §6 and a clear list of uncommitted changes; no commit, publish, deploy, or installed-app action.

- [ ] **Step 1: Run the complete automated suite from a clean shell in `D:\2Code\Christmas`.**

  Run and record exit status:
  - `npm test` — all node tests pass.
  - `npm run clock-alloc-test` — zero measured GC entries, heap growth `<= 64 KiB`, print ns/update.
  - `npm run star-test` — pass.
  - `npm run clock-gpu-test` — contract/pixels pass; steady and fade mean <= 14.0 ms on the named hardware; zero errors.
  - `npm run preview-test` — pass.
  - `npm run coords-test` — pass.
  - `npm run smoke` — zero page/console errors; capture printed fps/frames for the report.

- [ ] **Step 2: Inspect the fresh-start screenshot.**

  Open `tests/artifacts/01-tree.png` (and `04-snowflake.png` if present from the run) with the image viewer. Compare against the pre-change Aurora look: all three aurora bands, upper clouds, stars, particles, and film grain remain present with no obvious color/banding/noise discontinuity. If the smoke run did not refresh the screenshot, rerun smoke and inspect its newly written artifact. Do not edit artifacts by hand.

- [ ] **Step 3: Review diff and scope.**

  Run `git status --short` and `git diff --stat` (plus targeted diff of `web/js/engine.js`, tests, and `package.json`). Confirm:
  - Only `web/js/engine.js`, `tests/shader-clock.test.mjs`, new `tests/shader-clock-alloc.mjs`, new `tests/shader-clock-gpu.test.mjs`, `tests/star-halo.test.mjs`, `package.json`, and the approved design/plan docs are changed.
  - No commit, publish, deploy, installer artifact, or running-process change occurred.
  - Source review confirms `updateShaderClock`/`wrapPhase` are scalar-only and `_render` creates no clock object.

- [ ] **Step 4: Report evidence and stop for review.**

  Report the commands with actual results, allocation/heap numbers, steady/fade cadence means, any threshold exceptions, and the screenshot judgment. If any design §6 criterion failed, report it as failed and leave the worktree uncommitted; do not claim completion.
