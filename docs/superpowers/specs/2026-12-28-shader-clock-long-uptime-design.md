# Shader Clock Long-Uptime Design

- **Status**: APPROVED
- **Date**: 2026-12-28
- **Author**: lead (AI), from user-selected scope
- **Spec path**: `docs/superpowers/specs/2026-12-28-shader-clock-long-uptime-design.md`
- **Related plan**: `docs/superpowers/plans/2026-12-28-shader-clock-long-uptime.md`

## 1. Background and Problem

`web/js/engine.js` advances `AuroraEngine.time` as a JavaScript double and the
pre-change shaders receive that value as one 32-bit float (`uTime`). After hours
the float timestamp advances in coarse steps, so shimmer terms repeat frames.
The working tree already contains an unapproved prototype that wraps periodic
phases in JavaScript before uploading them. Its direction is correct, but the
prototype is not ready to ship:

1. `shaderClock(time)` returns a new object and new arrays on every frame. It
   violates the zero-per-frame-allocation requirement, and its tests duplicate
   expected rates without verifying the actual shader wiring.
2. The sky's non-periodic `fbm`/`noise` drift still uses raw `uTime`. At a
   sustained 75 Hz, float32 keeps only 65 of 76 frame timestamps at 2.78 days,
   33 of 76 at 3.03 days, and 5 of 76 at 30 days. The wrapped sine terms then
   move every frame while the affected slow-noise layers still stair-step.

The user asked to implement Phase 1 and fix both defects, and accepted the
recommendation to defer the Rust native-renderer migration. This design covers
only the shader clock work. The installed application is a separate deliverable
and is not replaced by this work.

## 2. Goals / Non-Goals

Goals:

- Keep the physical/simulation clock `AuroraEngine.time` in JavaScript double;
  never reset or modulo it.
- Upload bounded phases for every periodic shader term (particles, stars,
  aurora waves, palette) and the fractional film-grain phase.
- Bound the time inputs of every non-periodic shader noise term without a hard
  visual pop, preserving the current look at a fresh start.
- Perform the per-frame clock update with no object, array, closure, or string
  allocation after initialization.
- Keep the periodic rate constants in one place, and add a real GPU/uniform
  contract check so shader wiring and bounded uniforms cannot silently drift.
- Preserve the four formations, particle counts, pointer/glow/gust behavior,
  reduced-motion behavior, and 75 Hz steady-state performance.

Non-goals:

- Rust, Direct3D 11, HLSL, native host changes, or replacing WebView2.
- Changes to `main.js`, formations, CSS, audio, camera, photos, preview, or
  installer behavior.
- Reset-on-a-timer of the whole engine, a global GPU-time cap, or intentionally
  changing the visual design.
- Committing, publishing, deploying, or stopping/replacing the running
  installed instance. Those remain separately approved actions.
- Broad shader optimization. The only shader additions are those needed for
  bounded drift time and its fade.

## 3. Current State and Constraints

- `web/js/engine.js` contains the engine, GLSL sources, uniform upload code and
  the render loop. `tests/shader-clock.test.mjs` (untracked prototype test),
  `tests/star-halo.test.mjs`, and `package.json` are the existing prototype
  edits on top of `9cdfb18`.
- The only current caller of `shaderClock` is `AuroraEngine._render`. No public
  product API depends on it.
- The sky currently uses raw `uTime` only for these drift inputs: three aurora
  `curtain`/`fine` noise pairs, the upper cloud `fbm`, and the lower cloud
  `fbm`. All periodic sine/palette usage and grain can be handled by bounded
  phase values.
- WebGL2 / GLSL ES 3.00 is the target; uploaded scalar uniforms are float32.
  No new runtime or development dependency is allowed.
- The working tree prototype is not an approved release build. The running
  installed process and its executable must not be touched by implementation
  or tests.

### 3.1 Decisions vs claims

Binding decisions are the scope, interfaces, constants and acceptance criteria
below. Claims about current symbols/lines were checked against the working
tree on 2026-12-28 and must be rechecked before editing if the worktree moves.
Performance numbers from the preceding analysis are measurements of the
installed old build and an isolated headless prototype, not guarantees; the
implementation must re-measure its own steady-state behavior.

## 4. Approach

### 4.1 Chosen Approach

**Periodic channels: one preallocated mutable clock.**

`createShaderClock()` returns one plain object containing scalar fields.
`updateShaderClock(time, out)` performs only scalar writes and returns `out`.
`AuroraEngine` creates its clock once during initialization and calls the
updater once per render. Module-level helper `wrapPhase(radians)` computes the
non-negative `[0, 2π)` remainder without creating a closure per call.
All rate arithmetic stays in JavaScript double. The shader only adds already
wrapped phases to spatial/seed terms, so GLSL no longer owns duplicate rate
multipliers for those channels.

**Non-periodic noise: bounded generation-local time plus fade.**

The non-periodic drift inputs are split into generations. A generation's local
clock starts at zero and is never allowed to grow with total uptime. For
`P = 28800` seconds (8 h) and `F = 30` seconds:

- For `0 <= t < P - F`, the first generation is in steady state and its local
  time is exactly `t`; the rendered noise is the original formula.
- A fade occupies the last `F` seconds of each nominal `P` interval. At its
  start the old generation has run for `P` seconds (less for the first
  generation), and a fresh generation begins at local time 0. During the fade
  the old and new noise fields are evaluated and mixed by a smoothstep weight
  from 0 to 1. The old generation reaches at most `P + F` seconds of local
  time at the end of that fade.
- After the fade the new generation continues from local time `F`; at the next
  fade the cycle repeats. Every generation's local time stays in
  `[0, P + F]`, so float32 spacing stays at most about 1.95 ms at 75 Hz
  (frame period is 13.33 ms).
- The first generation is special-cased only at `t < P`: its local time is
  `t`, so a fresh run and the existing screenshots/equivalence tests use the
  original drift coordinates. The clock is stateless with respect to updates:
  it derives generation and local time from the double `time`, so tests may
  sample arbitrary times and large time jumps recover automatically.

Concretely, with `k = Math.floor(t / P)` and `r = t - k * P`:

```
oldLocal = (k === 0) ? r : F + r
if (r >= P - F):
    driftTimeA = oldLocal          // fade-out generation
    driftTimeB = r - (P - F)      // new generation, 0 .. F
    x = driftTimeB / F
    driftBlend = x * x * (3 - 2 * x)
else:
    driftTimeA = oldLocal          // sole visible generation
    driftTimeB = 0
    driftBlend = 0
```

At `t = P` the fade has just ended: the old field's weight is effectively 1
for the new generation at local time `F`, and the stateless next interval
reports that same new generation as `driftTimeA = F` with blend 0. Thus the
uploaded A/B/blend triples are piecewise, but the rendered field is continuous.

Only the noise-dependent pieces of the sky are mixed: each aurora band's
`(curtain, fine)` pair, the upper cloud `fbm`, and the lower cloud `fbm`.
Periodic waves, star twinkle, palette and grain are never cross-faded and
continue to advance every frame. A uniform branch skips the second sampling
outside the 30-second fade, so steady-state work is unchanged. During a fade,
only the 30-second window pays for two samples of those noise terms.

The constants `DRIFT_EPOCH_SECONDS = 28800` and `DRIFT_FADE_SECONDS = 30` are
exported descriptive constants (the exact rate/fade pair is a design decision,
not a hardware-tuned setting). Eight hours plus the fade stays below the
32768-second float exponent boundary and makes the fade 0.104% of uptime; 30
seconds is long enough for a slow dissolve and short enough to keep the dual
sampling negligible.

### 4.2 Alternatives and Trade-offs

1. **Keep the handoff prototype and accept raw noise drift.** Smallest diff,
   but does not fix the second defect: slow aurora/cloud texture still updates
   only a few times per second at 30 days. Rejected by the user's scope.
2. **Hard reset of raw time every few hours.** Cheap and bounded, but produces
   a visible discontinuity in clouds/curtains and makes manual test times
   discontinuous. Rejected; fade is the cost of continuity.
3. **Make procedural noise periodic and wrap its spatial offset.** Could avoid
   fade and double sampling, but requires replacing the hash/fbm lattice and
   changes the established visual noise pattern; higher risk for little
   steady-state gain since fades occur only 0.104% of the time. Not chosen.
4. **Keep returning a fresh clock object from a pure function.** Easiest to
   read and test, but knowingly allocates every frame in a 75 Hz hot path.
   Rejected by the zero-allocation constraint.
5. **Rust/native rewrite or whole-engine reset.** Out of scope and previously
   assessed as very low return for the current 75 Hz target. Not chosen.

## 5. Interfaces / Data / Error Handling

- `export function createShaderClock()` creates one reusable object with
  scalar fields: `frame`, `particleTwinkleA/B`, `starTwinkleA/B`, `starPhase`,
  `slowA/B`, `wave0A/B`, `wave1A/B`, `wave2A/B`, `wave3`, `driftTimeA/B`,
  `driftBlend`. All start at 0.
- `export function updateShaderClock(time, out)` updates every field in place
  from a finite non-negative double `time`, then returns `out`. It performs no
  allocation. The prototype-returning `shaderClock(time)` export is removed;
  tests use the preallocated API instead.
- `export const DRIFT_EPOCH_SECONDS = 28800` and
  `export const DRIFT_FADE_SECONDS = 30` make the drift schedule inspectable in
  tests.
- Sky uniforms replace `uTime` with `uDriftTimeA`, `uDriftTimeB`,
  `uDriftBlend`. Existing bounded uniform names remain:
  `uTwinkle`, `uStarPhase`, `uSlow`, `uWaveA/B/C`, `uWave3`, `uFramePhase`.
  Particle vertex shader keeps `uTwinkle`; composite shader is unchanged.
- `_clock` is created once on `AuroraEngine`; `_render` passes scalar fields
  directly to `gl.uniform*` (no indexing into freshly-created arrays).
- Inputs are engine-produced finite non-negative times. No new external input,
  persistence format, network call, or user-visible error path is introduced.
  Existing WebGL compile/link errors and context-loss handling remain as-is.

## 6. Acceptance Criteria (Executable)

1. `node --test tests/shader-clock.test.mjs` passes and covers:
   fresh-time equivalence for every periodic channel; bounded phases that
   advance correctly at 2.78 d, 3.03 d and 30 d; same-object update across
   consecutive frames; fresh-drift identity before the first fade; drift
   steady/fade/boundary values and bounds `0 <= driftTimeA <= P + F`,
   `0 <= driftTimeB <= F`, `0 <= driftBlend <= 1`; smooth monotonic blend
   through each fade's half-open interval `[kP + P - F, (k+1)P)` with the
   stateless reset at its right endpoint; recovery from large time samples.
   The hot-path updater's
   source must contain no per-call object/array/closure/string construction.
2. `npm test` passes all existing tests plus the updated shader-clock tests.
3. `npm run star-test` passes the production-derived star shader compile and
   halo-continuity regression.
4. A new browser contract test (`tests/shader-clock-gpu.test.mjs`, run by
   `npm run clock-gpu-test`) compiles the real sky/particle programs, confirms
   every production shader source contains no `uTime` reference, and freezes
   the loop to render known long-run times. Static assertions on the actual
   attached GLSL source require the crossfade to be written as
   `mix(old, new, uDriftBlend)` (old field first, new field second), with the
   new field sampled from `uDriftTimeB`, and reject any numeric multiplier on
   a single-rate pre-wrapped phase uniform (`uTwinkle`, `uStarPhase`, `uSlow`,
   `uWaveA/B/C`, `uWave3`); the existing spatial-hash coefficient on grain,
   `uFramePhase * 113.0`, is explicitly allowed. The test reads every
   surviving channel back with `gl.getUniform` and asserts equality (float32
   tolerance) against independently calculated expected values, not against the production
   clock function: sky `uTwinkle`, `uStarPhase`, `uSlow`, `uWaveA/B/C`,
   `uWave3`, `uFramePhase`, `uDriftTimeA/B`, `uDriftBlend`; particle
   `uTwinkle`; the unchanged composite program exposes no clock uniform. It
   also renders fixed frames one 1/75 s
   step before, at, and after the first fade start and first reset, reads the
   actual pixels, and computes mean absolute RGB difference in normalized
   [0,1] channel units. At each boundary (first fade start and first reset),
   the boundary-to-previous-frame difference must be at most twice the
   difference between the two preceding control frames plus 0.05/255, with
   zero GL or page errors. This catches reversed or swapped fade inputs at
   both endpoints.
5. `npm run smoke`, `npm run preview-test`, `npm run coords-test` pass with
   zero page or console errors. Smoke's logged fps is informational here (its
   assertion is only `frames > 30`); the captured fresh-start frame is
   inspected by the reviewer against the pre-change look for no obvious
   regression.
6. Performance/allocation verification is executable:
   - `npm run clock-alloc-test` runs a new
     `tests/shader-clock-alloc.mjs` with `node --expose-gc`. The script warms
     up 100,000 updates at a 1/75 s step, calls `global.gc()`, waits for the
     event loop to settle, attaches `PerformanceObserver({entryTypes:['gc']})`,
     records `heapUsed`, then executes 1,000,000 consecutive updates on one
     preallocated object. After yielding once, it asserts the returned object
     is identical, there were zero GC entries in the measured window, and
     `heapUsed` grew by at most 64 KiB. It prints elapsed time and nanoseconds
     per update. The updater source scan in criterion 1 is supplementary only,
     not the allocation proof.
   - `npm run clock-gpu-test` also measures end-to-end frame cadence in the
     same headless-Chrome test at 1920x1080 on the named development hardware
     (i7-12700, GTX1660 SUPER, ANGLE D3D11, 75 Hz). After 60 warm-up animation
     frames, it records 240 `requestAnimationFrame` timestamps with the engine
     at 30 days and asserts a mean interval of at most 14.0 ms (about 5%
     tolerance, >=71.4 fps). It then sets the clock to the midpoint of the
     first scheduled fade after 30 days, skips 10 frames, records 120
     timestamps still inside that 30-second fade, and applies the same 14.0 ms
     mean threshold. Zero page, console, or GL errors are allowed. This
     measures actual presented cadence, including asynchronous GPU work from
     the fade branch, rather than trusting CPU `_render` timing. On hardware
     other than the named machine the cadence numbers are reported as
     non-acceptance diagnostics.

## 7. Risks and Rollback

- **Fade appearance risk:** the new-generation fade is continuous in value by
  construction, but whether the slow morph is perceptible is a visual judgment.
  Verification renders a fade-midpoint frame and inspects it; if unacceptable,
  tune only `DRIFT_FADE_SECONDS`/`DRIFT_EPOCH_SECONDS` through a design
  amendment rather than reverting to raw time.
- **Shader branch/resource risk:** the fade branch may increase shader
  register use or fail compilation on a driver. Contract and smoke tests catch
  compile errors; steady/fade measurements catch regressions. Rollback is
  confined to the shader changes.
- **Wiring risk:** a renamed or unused uniform could silently leave a channel
  frozen, and a reversed fade could still compile. The GPU contract test
  asserts independently expected values for every surviving channel, checks
  the actual attached GLSL mix direction and absence of rate multipliers, and
  compares actual boundary-frame pixels. The old return-object API is removed
  so it cannot be called accidentally.
- **Rollback:** all product edits are confined to `web/js/engine.js` and test/
  script edits. Revert those files/hunks to the baseline or prior prototype if
  verification fails. Never alter the running installed executable for this
  work.

## 8. Plans (Execution Plan Reference)

- Plan file: `docs/superpowers/plans/2026-12-28-shader-clock-long-uptime.md`
- Status: approved at G2; implementation delegated to subagents
- Note: This plan is a preliminary plan only: later agents may challenge it and propose revisions, but must not modify the original plan file; revisions require user approval and a new version, and the original stays archived for rollback.

## 9. Approval Record

G1 approval was given after the user received the design path, the summary of
the chosen approach, and the verification criteria in the preceding message.

- **Date**: 2026-12-28
- **Approval target**: `docs/superpowers/specs/2026-12-28-shader-clock-long-uptime-design.md`
- **User's exact words**: `approve`
- **Approval scope**: Implement Phase 1 and repair both identified defects under this design: preallocated scalar shader clock, bounded noise drift with generation crossfade, and the required tests/verification. This is not approval to commit, publish, deploy, or replace the installed running application.
- **Plan SHA-256**: `F4B739A453B46FEB004F97002A2E94EABF7F1B83E1FB56557394232EDD07F00A`, recorded at G2 before implementation

G2 approval was given after the user received the plan path, its four-task
scope, and the execution-method choice.

- **Date**: 2026-12-28
- **Approval target**: `docs/superpowers/plans/2026-12-28-shader-clock-long-uptime.md`
- **User's exact words**: `approve.  subagent implement`
- **Approval scope**: Execute the approved plan in the current feature-branch
  working tree using implementer subagents and controller-dispatched reviews.
  Commits, publishing, deployment, and replacing the running installed
  application remain outside this approval.
