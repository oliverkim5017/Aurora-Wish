# Vendored MediaPipe Tasks Vision assets

Runtime assets are pinned and served locally so hand tracking works offline.
No file here is fetched from the network at runtime.

| File | Source |
|---|---|
| `vision_bundle.mjs` | `@mediapipe/tasks-vision@1.5.0` (`vision_bundle.mjs`, ES module build) |
| `wasm/vision_wasm_internal.js`, `wasm/vision_wasm_internal.wasm` | `@mediapipe/tasks-vision@1.5.0` (`wasm/`, standard runtime) |
| `wasm/vision_wasm_module_internal.js`, `wasm/vision_wasm_module_internal.wasm` | `@mediapipe/tasks-vision@1.5.0` (`wasm/`, module runtime) |
| `gesture_recognizer.task` | `https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task` (float16, version 1) |
| `LICENSE` | Apache License 2.0 from the npm package |

The package `@mediapipe/tasks-vision@1.5.0` (resolved from the configured npm
registry, tarball `mediapipe-tasks-vision-1.5.0.tgz`) was unpacked at build
time. Version 1.5.0 ships `vision_wasm_internal.*` and
`vision_wasm_module_internal.*` rather than `*_nosimd_*` files; both runtime
variants were vendored. MediaPipe is © Google LLC and licensed under
Apache-2.0. The gesture recognizer model is distributed by Google as part of
MediaPipe; see the [MediaPipe Gesture Recognizer documentation](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer)
for model details. Processing happens locally in the browser; no frames leave
the machine.
