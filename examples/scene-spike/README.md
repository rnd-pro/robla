# Scene compositor spike

A measurement spike, not the scene runtime and not part of the package: one Clay Forest frame drawn by one WebGL2
context. The plates and two fog sheets are drawn by `compositor.js`; the Clay Crow is the engine's own skeletal avatar
hosted in the same context (`createSkeletalAvatar({ gl })`), so there is no second renderer.

- `clay-forest.scene.json`: a draft `robla-scene-v0` document with a desktop and a portrait composition, five layers
  at independent depths, a camera dolly, a foreground layer that crosses in front of the crow, fog and pointer sway.
- `scene.json` and `runtime.html`: the same scene as a `robla-scene-v0` document played by `robla/scene`, the page
  `measure.mjs --page runtime.html` measures to compare the runtime with the spike.
- `prepare.mjs`: draws the placeholder plates (flat shapes with alpha; every plate is marked `placeholder` in the
  scene) and copies the packed crow from `CROW_OUT` (default `tmp/avatar-clay-crow/out`). Both stay out of Git.
- `measure.mjs`: frame intervals and CPU time per frame over the dolly at 1440x900 (pixel ratio 2), 390x844 and
  844x390 (pixel ratio 3) in headless Chrome on the GPU, a run that waits for the GPU each frame, the start on an
  emulated Fast 4G link, the still without WebGL2, heap, textures and transfer.

```sh
node examples/scene-spike/prepare.mjs
node avatars/tools/serve.mjs <port>   # then open /examples/scene-spike/index.html (?reduced, ?sync)
node examples/scene-spike/measure.mjs --port <port> --debug-port <port> --profile <empty dir> --out <dir>
```
