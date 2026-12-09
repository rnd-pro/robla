# 2D Skeletal Avatars (`robla/avatar`)

`robla/avatar` provides the built-in round robot presenter (`robotPortraitMarkup()`, `mouthOpenForClock`, `mouthFormForState`, `mouthTongueForClock`) and a WebGL2 layered 2D skeletal avatar engine (`robla-avatar-v2`).

## AI Agent Workflow

Custom tour characters can be generated layer-by-layer with an image model and rigged, packed, and verified by an AI coding agent using the bundled Robla skill:

```sh
npx skills add rnd-pro/robla
```

See [skills/robla/SKILL.md](../skills/robla/SKILL.md) (*Building a skeletal tour character*) for the full authoring and verification workflow.

## Runtime & Framing

On a page, `<robla-avatar>` ([components.md](./components.md#robla-avatar)) does the loading, density, framing, pointer gaze and tour following below; the engine API is for custom integrations.

```js
import { createSkeletalAvatar, loadAvatar } from 'robla/avatar';

const avatar = createSkeletalAvatar({ canvas, ...(await loadAvatar('/avatar/avatar.json')) });
avatar.setSpeechClock(() => speech.getClock());
avatar.lookAt(0.4, -0.2); // x, y in -1..1 from center; null looks ahead
avatar.setParameter('blush', 0.8);
```

- **Idle & speech:** Breathes, blinks, and drifts at rest; turns head and eyes toward `lookAt(x, y)` or `onCue` targets; swings hair on physics chains; drives mouth shapes from the speech clock; pauses off-screen and resizes with its canvas.
- **Moods & hand poses:** `setState('happy' | 'hint' | 'wrong' | 'listening' | 'idle')` (driven by scene `mood` frontmatter during tours) poses face expressions and `arm.l.wave` / `arm.r.wave` hands. Greetings/goodbyes raise `arm.r` when declared.
- **Viewport & head framing:** `view: { x, y, width, height }` sets the visible canvas region (`setView(view)` updates it on resize). Avatars declaring `head: [x, y, width, height]` (and optional `eyeLine`) can use `fitAvatarHead(avatar, { width, height, area })` to center and contain the head inside a safe screen area.
- **Atlas variants:** `loadAvatar(url, { pixelsPerUnit })` and `pickAtlas(avatar.atlas, { pixelsPerUnit, maxTextureSize })` select the smallest atlas variant matching screen density and GPU texture limits. Cross-origin atlases require CORS headers.

## Avatar Format (`robla-avatar-v2`)

An avatar consists of `avatar.json` and an atlas image:

- **`canvas` & `atlas`:** Canvas dimensions and atlas metadata (`file`, `width`, `height`, optional `density` and `variants`).
- **`parameters`:** `{ id, min, max, default, keys? }` channels. Engine-driven parameters include `breath`, `eyes.open`, `mouth.open`, `mouth.form`, `head.yaw`, `head.pitch`, `head.roll`, `body.yaw`, `gaze.x`, `gaze.y`, `eyes.smile`, `brows.y`, `brows.angle`, and physics outputs.
- **`nodes`:** Hierarchical tree (`parent`) of **bones** (`pivot`, `keyforms` `[angle, x, y, scaleX, scaleY]`), **warps** (`rect`, `grid` Catmull-Rom deformation), and **turn** nodes (`center`, `radius`, `depth`, `yaw`, `pitch`, `angle` for parallax head turns). Keyforms are multilinear over `axes`.
- **`physics`:** Point-mass chains (`segments`, `length`, `direction`, `gravity`, `stiffness`, `damping`, `wind`) driven by `inputs` (`x`, `y`, `angle`) and writing segment angles/offsets to `outputs`.
- **`parallax`:** Inner parallax offsets `[dx, dy]` over `axes`, applied per-vertex by layer `parallax.weights`.
- **`layers`:** `{ id, parent, order, mesh, rect, frames, bind?, frameSwitch?, orderSwitch?, opacity?, blend?, clip?, parallax? }` supporting `normal`/`multiply`/`screen`/`add` blend modes, soft alpha `clip` masks, and multi-bone `bind` skinning (including `{ fade }`, `{ grow }`, `{ near }`, and `'rest'` weight gradients for `robla avatar-pack`).
- **Validation & headless evaluation:** `validateAvatar(avatar)` returns `{ valid, errors, warnings }`; `createRig` and `createPhysics` run without a DOM.

## Packing & Verification CLI

Pack full-canvas layer PNGs (`<layer>.png`, `<layer>@<frame>.png`) into a cropped, silhouette-meshed `atlas.png` + `avatar.json` (Node only, also via `packAvatar` and `readSkin` in `robla/avatar/pack`):

```sh
npx robla avatar-pack <rig.json> <skinDir> --out <dir> [--scale 2]
```

Check an avatar for missing engine inputs, flat head turns, identical state faces, fewer than 3 mouth positions, or missing physics/parallax:

```sh
npx robla avatar-check <avatar.json> [--json]
```

Inspect poses, state faces, and individual layers in the browser with `examples/avatar/check.html?avatar=<url>` and `examples/avatar/live.html?avatar=<url>` (served from the repo root via `node avatars/tools/serve.mjs`).
