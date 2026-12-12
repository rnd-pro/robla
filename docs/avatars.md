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
- **Moods & hand poses:** `setState('happy' | 'hint' | 'wrong' | 'listening' | 'idle')`, or a state of the avatar's own `moods` (driven by scene `mood` frontmatter during tours), poses face expressions and `arm.l.wave` / `arm.r.wave` hands. Greetings/goodbyes raise `arm.r` when declared. `playGesture(name)` plays one of the avatar's own gestures (`gestures()` lists them); during tours a scene's `gesture` frontmatter plays one as its line starts.
- **Overrides:** `applyOverrides(overrides)` tunes a finished avatar live with a `robla-avatar-overrides` v1 file: physics chain `gravity`, `stiffness`, `damping`, `wind` (`CHAIN_TUNING`), a parallax `gain` per entry (`PARALLAX_TUNING`), the runtime parameters of an effect (`runtimeEffectParams`) and mood values (`MOOD_FIELDS`), each within its bounds. The file names `avatarId` and `avatarSha256`, the SHA-256 of the avatar.json it was tuned on (`loadAvatar` returns it as `sha256`; pass it to `createSkeletalAvatar`). A hash mismatch or a value out of bounds refuses the whole file with the reasons. `describeOverrides(avatar, overrides)` lists what can be tuned; `robla avatar-overrides <avatar.json> [overrides.json] [--out merged.json]` checks a file and writes the merged avatar for a build.
- **Dancing:** `setMusicClock(() => ({ playing, positionMs, beats }))` gives the avatar the beats of a track (see [Music](#music)). It dances in its own `groove`, on top of its speech, gaze and mood: movements land on the beat, fade with quiet music and ease out on pause. While its speech clock plays it sings (steady head, active hands and body), otherwise it listens (nods along).
- **Viewport & head framing:** `view: { x, y, width, height }` sets the visible canvas region (`setView(view)` updates it on resize). Avatars declaring `head: [x, y, width, height]` (and optional `eyeLine`) can use `fitAvatarHead(avatar, { width, height, area })` to center and contain the head inside a safe screen area.
- **Atlas variants:** `loadAvatar(url, { pixelsPerUnit })` and `pickAtlas(avatar.atlas, { pixelsPerUnit, maxTextureSize })` select the smallest atlas variant matching screen density and GPU texture limits. Cross-origin atlases require CORS headers.

## Avatar Format (`robla-avatar-v2`)

An avatar consists of `avatar.json` and an atlas image:

- **`canvas` & `atlas`:** Canvas dimensions and atlas metadata (`file`, `width`, `height`, optional `density` and `variants`).
- **`parameters`:** `{ id, min, max, default, keys? }` channels. Engine-driven parameters include `breath`, `eyes.open`, `mouth.open`, `mouth.form`, `head.yaw`, `head.pitch`, `head.roll`, `body.yaw`, `gaze.x`, `gaze.y`, `eyes.smile`, `brows.y`, `brows.angle`, and physics outputs.
- **`nodes`:** Hierarchical tree (`parent`) of **bones** (`pivot`, `keyforms` `[angle, x, y, scaleX, scaleY]`), **warps** (`rect`, `grid` Catmull-Rom deformation), and **turn** nodes (`center`, `radius`, `depth`, `yaw`, `pitch`, `angle` for parallax head turns). Keyforms are multilinear over `axes`.
- **`physics`:** Point-mass chains (`segments`, `length`, `direction`, `gravity`, `stiffness`, `damping`, `wind`) driven by `inputs` (`x`, `y`, `angle`) and writing segment angles/offsets to `outputs`.
- **`groove`:** How the character dances: `{ <move>: { amount, band?, beats?, alternate? } }`, `amount` in 0..1. Moves and the band each listens to by default: `nod` and `bounce` (`low`), `sway` (`low`, one side every `beats`: 1, 2 or 4), `hands` (`mid`, on beats 2 and 4, by turns with `alternate`), `lift` (`high`, the head rises between beats). Without `groove` the avatar sways and nods gently; `{}` keeps it still.
- **`parallax`:** Inner parallax offsets `[dx, dy]` over `axes`, applied per-vertex by layer `parallax.weights`.
- **`moods`** (optional): `{ [state]: { 'eyes.smile', 'brows.y', 'brows.angle', 'mouth.form', roll, arms: [left, right], lean } }` over the engine's `AVATAR_MOODS`; a partial state changes only the values it names, a new state starts from `idle`. **`gestures`** (optional): `{ greeting: { words, holdMs, wave }, speechBeat, custom? }` over `AVATAR_GESTURES`; `custom` names the avatar's own timed motions, `{ [name]: { durationMs, tracks: { [input]: [[time, value], ...] } } }`, times from 0 to 1 of the duration, eased between keys. Avatars without them behave as before.
- **`absent`** (optional): parts the character does not have because its master does not show them (`brows`), so the checks do not ask for their inputs. `baseLevel(avatar)` reports which base visemes (`default`, `slight`, `a`, `ee`, `oh`) and moods the avatar shows, and its extensions (own moods and gestures).
- **`layers`:** `{ id, parent, order, mesh, rect, frames, bind?, frameSwitch?, orderSwitch?, opacity?, blend?, clip?, parallax? }` supporting `normal`/`multiply`/`screen`/`add` blend modes, soft alpha `clip` masks, and multi-bone `bind` skinning (including `{ fade }`, `{ grow }`, `{ near }`, and `'rest'` weight gradients for `robla avatar-pack`).
- **Validation & headless evaluation:** `validateAvatar(avatar)` returns `{ valid, errors, warnings }`; `createRig` and `createPhysics` run without a DOM.

## Music

`robla/music` finds the beats of a track with a steady tempo in 4/4: `analyzeMusic(samples, sampleRate)` takes one channel of samples (an `AudioBuffer` channel or `readWav(bytes)`) and returns `{ bpm, confidence, beats }`. A beat is `{ ms, bar, low, mid, high, energy }`: its place in the bar (0 is the downbeat), how hard kick and bass (`low`), snare and claps (`mid`) and hats (`high`) hit, and how loud the music is, all in 0..1. `confidence` near 0 means no steady beat. Measure a track once and ship the result:

```sh
npx robla beats track.wav --out music.json
```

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
