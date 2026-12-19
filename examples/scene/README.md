# Scene page and measurements

A scene played by `<robla-scene>` (`index.html`), and the script that measures it (`measure.mjs`). Not part of the
package. Without a `src` the page plays `scene.json`, a placeholder Clay Forest whose plates `prepare.mjs` draws (flat
shapes with alpha, each marked `placeholder`) next to a copy of the packed Clay Crow; both stay out of Git.

- `index.html?src=<scene.json>`: any scene served from the repository root. `voice=<narration manifest>` speaks its
  line cues (with `project=<compiled tour>` for each line's mood and gesture), `still` holds it in reduced motion.
  `sound` plays the scene's own sound and shows a Sound button that keeps the choice as the Robla site does.
  A click replays the scene from the start; browsers play its voice and sound only after such a click.
- `measure.mjs`: frame intervals and CPU time per frame at 1440x900 (pixel ratio 2), 390x844 and 844x390 (pixel ratio
  3) in headless Chrome on the GPU, a run that waits for the GPU each frame, poster and first live frame on an emulated
  Fast 4G link with the transfer per viewport, the poster without WebGL2, reduced motion, how far a line's audio runs
  behind its cue, and a long desktop loop (`--steps loop`, 300 s by default); `--sound` plays the scene's sound in
  the frame runs.

```sh
node examples/scene/prepare.mjs
node avatars/tools/serve.mjs <port>   # then open /examples/scene/index.html?src=<scene.json path>
node examples/scene/measure.mjs --port <port> --debug-port <port> --profile <empty dir> --out <dir> [--src <path>]
```
