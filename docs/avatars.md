# 2D Skeletal Avatars (`robla/avatar`)

`robla/avatar` provides the built-in round robot presenter (`robotPortraitMarkup()`, `mouthOpenForClock`, `mouthFormForState`, `mouthTongueForClock`) and a WebGL2 layered 2D skeletal avatar engine (`robla-avatar-v2`).

## AI Agent Workflow

Custom tour characters can be generated layer-by-layer with an image model and rigged, packed, and verified by an AI coding agent using the bundled Robla skill:

```sh
npx skills add rnd-pro/robla
```

See [skills/robla/SKILL.md](../skills/robla/SKILL.md) (*Building a skeletal tour character*) for the full authoring and verification workflow, and [skills/robla/photoreal-human.md](../skills/robla/photoreal-human.md) for a realistic human cut from one photographic master.

## Runtime & Framing

On a page, `<robla-avatar>` ([components.md](./components.md#robla-avatar)) does the loading, density, framing, pointer gaze and tour following below; the engine API is for custom integrations.

```js
import { createSkeletalAvatar, loadAvatar } from 'robla/avatar';

const avatar = createSkeletalAvatar({ canvas, ...(await loadAvatar('/avatar/avatar.json')) });
avatar.setSpeechClock(() => speech.getClock());
avatar.lookAt(0.4, -0.2); // x, y in -1..1 from its eyes (GAZE_REACH units); null looks ahead
const aim = avatar.aimAt({ x: event.clientX, y: event.clientY }); // a point of the page, seen from its eyes
avatar.lookAt(aim.x, aim.y);
avatar.setParameter('blush', 0.8);
```

- **Idle & speech:** Breathes, blinks, and drifts at rest; turns head and eyes toward `lookAt(x, y)` or `onCue` targets; swings hair on physics chains; drives mouth shapes from the speech clock; pauses off-screen and resizes with its canvas.
- **Moods & hand poses:** `setState('happy' | 'hint' | 'wrong' | 'listening' | 'idle')`, or a state of the avatar's own `moods` (driven by scene `mood` frontmatter during tours), poses face expressions and `arm.l.wave` / `arm.r.wave` hands. Greetings/goodbyes raise `arm.r` when declared; `wave()` raises and waves it on demand, without speech (`canWave()` tells whether the rig has it). `playGesture(name)` plays one of the avatar's own gestures (`gestures()` lists them); during tours a scene's `gesture` frontmatter plays one as its line starts.
- **Overrides:** `applyOverrides(overrides)` tunes a finished avatar live with a `robla-avatar-overrides` v1 file: physics chain `gravity`, `stiffness`, `damping`, `wind` (`CHAIN_TUNING`), a parallax `gain` per entry (`PARALLAX_TUNING`), the runtime parameters of an effect (`runtimeEffectParams`) and mood values (`MOOD_FIELDS`), each within its bounds. The file names `avatarId` and `avatarSha256`, the SHA-256 of the avatar.json it was tuned on (`loadAvatar` returns it as `sha256`; pass it to `createSkeletalAvatar`). A hash mismatch or a value out of bounds refuses the whole file with the reasons. `describeOverrides(avatar, overrides)` lists what can be tuned; `robla avatar-overrides <avatar.json> [overrides.json] [--out merged.json]` checks a file and writes the merged avatar for a build.
- **Dancing:** `setMusicClock(() => ({ playing, positionMs, beats }))` gives the avatar the beats of a track (see [Music](#music)). It dances in its own `groove`, on top of its speech, gaze and mood: movements land on the beat, fade with quiet music and ease out on pause. While its speech clock plays it sings (steady head, active hands and body), otherwise it listens (nods along).
- **Viewport & head framing:** `view: { x, y, width, height }` sets the visible canvas region (`setView(view)` updates it on resize). One placement (`placeAvatar`) maps canvas units to the drawing buffer for the renderer and for every coordinate the avatar gives: `toClient([x, y])` (a canvas point in the viewport), `eyes()` (its eyes there, from `avatarEyes`) and `aimAt(point)`. A page that shows a still of the avatar while it loads places the still with the same `placeAvatar` from `robla/avatar/layout` (that module alone), given the rest heights of the avatar's bottom cuts as `findBottomCuts` finds them, so the avatar replaces the still in place at any size. Avatars declaring `head: [x, y, width, height]` (and optional `eyeLine`) can use `fitAvatarHead(avatar, { width, height, area })` to center and contain the head inside a safe screen area.
- **Standing:** `standAvatar(stance, box, options)` gives the view of a partial-body avatar that stands on a line of a box of any proportions: the bottom of the stance's `view` on `bottom` (the box's bottom edge by default), the figure as large as its head's `reach` allows below `top` with `clearance` (4% of the free height), and a horizontal `fit`: `contain` keeps the view's whole width in the box, `crop` enlarges the figure around its `eyes` (up to 2 times) while the head's reach stays `margin` (4% of the width) inside the sides, so shoulders and body may pass the sides and the bottom. In either fit the figure then rises into the room left above its head as long as its bottom stays at or below `rise` (the line itself by default). `maxScale` caps the size in either fit, `align: 'eyes'` centres the eyes instead of the view, and with `anchor: 'stand'` a `floor` lifts a figure whose eyes would fall below it and a `rise` above the line lets it up into the room above its head, for a page that fits the head into a free area of its own (a tour, between its header and its content). `measureStance(avatar)` measures `eyes` (see `avatarEyes`) and `reach` (`top`, `left`, `right` of the layers `head.pitch` moves furthest, not the body a rig carries a little with the head, over the head and body carriers at their ends, breathing in, physics outputs at their ends and the avatar's own gestures) from the rig alone; a page keeps it with the avatar to place a still before the avatar loads, and measures it again when the rig changes. The view's bottom stands on the line at any proportions, so the bottom cut's 5% drop (`bottomCutDrop`) only covers a view that ends just below the cut, lowering the cut onto the line; `stand` ends the view at the cut.
- **Placement profiles:** the rig holds the anatomy (the stance: eyes, head reach, the region and its bottom cut); how a page presents it is a set of settings resolved by `resolvePlacement({ profile, avatar, scene, timed, timeMs })` from the engine defaults (`PLACEMENT_DEFAULTS`), a context profile (`PLACEMENT_PROFILES`: `catalog`, `card`, `tour-desktop`, `tour-mobile`), the avatar's overrides, the scene's overrides and the timed overrides active at `timeMs` (`{ atMs, untilMs?, ...settings }`). Avatar and scene overrides hold settings for every profile and, under `profiles`, for one. Settings: `fit` (`contain`, `crop`) and, apart from it, `anchor`: `bottom` (the region's bottom on the line), `stand` (the same, with `floor` and `rise`), `head-top` (the head's reach at the clearance under `top`), `eye-line` (the eyes at `eyeTarget`, a share of the free region from `top` down to `panel`, the top of the page's active UI), `adaptive` (Adaptive Eye Line, below), `center` or `top` (below); `clearance` (room above the head's reach, a share of the free height), `bottomOffset` (the line moved up, a share of the free height), `scale` (times the size the box allows), `maxZoom` (the limit of `crop`) and `margin` (beside the head in `crop`); `PLACEMENT_TUNING` holds their bounds. The `tour-mobile` profile takes `adaptive` (the phone default); `tour-desktop` keeps `stand`. `center` puts the middle of the region at the middle of the free region (from `top` to `panel`), and the head's reach at that middle limits the size (constraint `head`). `top` puts the top of the region on the top edge of the box, not on the free region's `top`; its size is capped where the region's bottom would pass the line (constraint `line`), and it has no head clearance, so a header may cover the head. Neither moves for `rise` or `gap`. For both, `scale` multiplies the size within those caps (a figure at a cap does not grow), `bottomOffset` only moves the line, so it can limit the size of `top` but never shifts the middle or the top edge, and `crop` zooms around the same middle or top edge within its limits (`maxZoom`, `margin`, the caps). Every anchor takes the same size, so anchors compare on identical inputs; `eye-line` keeps the eyes on the target at rest and makes the figure smaller around them when its head's reach would pass the clearance, and `head-top` and `eye-line` move a figure down rather than open a gap above `rise`. `adaptive` starts from the `head-top` placement on the same inputs and takes the largest size up to it that puts the eyes on `eyeTarget` with the head below the clearance, never under `minScale` of the `head-top` size (nor under the size that keeps the region's bottom below `rise`); where the head does not fit at that size the eyes go lower, at most `eyeDeviation` of the free height, or with `headGuard` off stay on the target and let the head pass the clearance. It takes the `head-top` placement, and names why in `fallback`, without a measured head reach (`no-reach`), when no size up to the `head-top` one keeps the bottom below `rise` (`gap`) or when the eyes would go lower than allowed (`deviation`). `standAvatarPlacement` returns the view with the scale, the eyes, the target, the head's top, the clearance line, the constraints that decided them and `fallback`. Missing rig data: without eyes (no gaze layers, no `head` and `eyeLine`) `measureStance` gives null and the page keeps its own framing; without layers that move with `head.pitch` its `reach` is null and the whole region counts as the head.
- **Bottom cut:** a partial-body avatar (a bust or a waist-up figure) stands on the bottom edge of its canvas element with no gap. Its layers whose art ends in a straight horizontal edge (at least 15% of the avatar's canvas width, keeping its width over the last 16 canvas units; rounded bottoms, feet, hands and eyes do not count) are found from the atlas alpha when the avatar is created. When the lowest cut ends above the drawn bottom edge (the `view`'s bottom, or lower when the view is centred in a taller element) by at most 5% of the drawn height, the whole figure is lowered onto that edge; and while a cut is at or below the edge, it is stretched down each frame so its solid art reaches 2 device pixels past it, through its own fade, texture filtering, pixel rounding, breathing and turns: the overlap needed at rest in a fixed band above the cut, what a breath or a turn lifts it by over the layer's whole height, so breathing never squeezes the band. Full-body avatars, and cuts further inside the view or well below it, draw as packed. Nothing to set; an atlas from another origin needs CORS headers, as for WebGL.
- **Shared context:** `createSkeletalAvatar({ gl, avatar, atlas })` hosts the avatar in a WebGL2 context its page already draws a scene in, instead of a context of its own: it draws over what the host drew without clearing, runs no frame loop or observers, and the host calls `drawFrame(timeMs)` at the avatar's place in its draw order and `setBufferSize(width, height)` with its drawing buffer. `setView` then places it in the host's buffer, so `toClient`, `eyes` and `aimAt` read the host's canvas. `createAvatarRenderer({ gl })` is the same for the renderer alone.
- **Atlas variants:** `loadAvatar(url, { pixelsPerUnit })` and `pickAtlas(avatar.atlas, { pixelsPerUnit, maxTextureSize })` select the smallest atlas variant matching screen density and GPU texture limits. Cross-origin atlases require CORS headers.

## Avatar Format (`robla-avatar-v2`)

An avatar consists of `avatar.json` and an atlas image:

- **`canvas` & `atlas`:** Canvas dimensions and atlas metadata (`file`, `width`, `height`, optional `density` and `variants`).
- **`parameters`:** `{ id, min, max, default, keys? }` channels. Engine-driven parameters include `breath`, `eyes.open`, `mouth.open`, `mouth.form`, `head.yaw`, `head.pitch`, `head.roll`, `body.yaw`, `gaze.x`, `gaze.y`, `eyes.smile`, `brows.y`, `brows.angle`, and physics outputs.
- **`nodes`:** Hierarchical tree (`parent`) of **bones** (`pivot`, `keyforms` `[angle, x, y, scaleX, scaleY]`), **warps** (`rect`, `grid` Catmull-Rom deformation), and **turn** nodes (`center`, `radius`, `depth`, `yaw`, `pitch`, `angle` for parallax head turns). Keyforms are multilinear over `axes`.
- **`physics`:** Point-mass chains (`segments`, `length`, `direction`, `gravity`, `stiffness`, `damping`, `wind`) driven by `inputs` (`x`, `y`, `angle`) and writing segment angles/offsets to `outputs`.
- **`groove`:** How the character dances: `{ <move>: { amount, band?, beats?, alternate? } }`, `amount` in 0..1. Moves and the band each listens to by default: `nod` and `bounce` (`low`), `sway` (`low`, one side every `beats`: 1, 2 or 4), `hands` (`mid`, on beats 2 and 4, by turns with `alternate`), `lift` (`high`, the head rises between beats). Without `groove` the avatar sways and nods gently; `{}` keeps it still.
- **`parallax`:** Inner parallax offsets `[dx, dy]` over `axes`, applied per-vertex by layer `parallax.weights`.
- **`moods`** (optional): `{ [state]: { 'eyes.smile', 'brows.y', 'brows.angle', 'mouth.form', roll, arms: [left, right], lean, speakingSmile, smileReturnMs } }` over the engine's `AVATAR_MOODS`; a partial state changes only the values it names, a new state starts from `idle`. Speech and smile take turns: while a phrase plays (its words and the short gaps between them) a state keeps only its `speakingSmile` share (0..1) of its smile, `eyes.smile` and a corner-lifting `lean`, and the smile comes back over `smileReturnMs` in a pause and after the phrase; the default share 1 keeps the whole smile on every word, as before. **`gestures`** (optional): `{ greeting: { words, holdMs, wave }, speechBeat, custom? }` over `AVATAR_GESTURES`; `custom` names the avatar's own timed motions, `{ [name]: { durationMs, tracks: { [input]: [[time, value], ...] } } }`, times from 0 to 1 of the duration, eased between keys. Avatars without them behave as before.
- **`motion`** (optional): `{ steering?: { [input]: seconds }, limits?: { [input]: largest |value| } }` over the engine's `STEERED` and the reach of a look (`LOOK_REACH`). `steering` sets how fast a steered input follows its target (0.01..1 s; a turn reads natural when the eyes lead, then the head, then the body); `limits` caps how far the engine turns `head.yaw`, `head.pitch`, `head.roll` and `body.yaw` (0..1), on a look, a mood's tilt and the avatar's own gestures, within the motion its layers cover. The overrides' `motion` section tunes both. Avatars without it move as before.
- **`absent`** (optional): parts the character does not have because its master does not show them (`brows`), so the checks do not ask for their inputs.
- **`mouthMechanics`** (optional): how the mouth may move, `independent` (default), `jaw` or `anatomical`; see [Base standard](#base-standard).
- **`layers`:** `{ id, parent, order, mesh, rect, frames, bind?, frameSwitch?, orderSwitch?, opacity?, blend?, clip?, parallax? }` supporting `normal`/`multiply`/`screen`/`add` blend modes, soft alpha `clip` masks, and multi-bone `bind` skinning (including `{ fade }`, `{ grow }`, `{ near }`, and `'rest'` weight gradients for `robla avatar-pack`). Layers with the same `opacity` keyforms form a set that shows together, whatever their clips (an open eye: whites, pupils, rim). Sets whose keyforms over the same `axes`, with one blend, add up to 1 at every keyform are alternatives (a head per mouth shape; the open eye and the closed lids): they cross-fade, each set drawn over the ones below it at its share, so neither the page nor a lower layer of a set shows through them half-way through a change.
- **Validation & headless evaluation:** `validateAvatar(avatar)` returns `{ valid, errors, warnings }`; `createRig` and `createPhysics` run without a DOM.

## Base standard

Every avatar meets one minimum functional standard, whatever its style; anything above it (more mouths, own moods, own gestures) is an optional extension. `baseLevel(avatar)` reports the avatar criteria, `robla avatar-check` reports their failures as findings, and the production editor's base report (`base.report`) adds the workspace criteria and lists every criterion as met, missing or left to review.

Checked from the avatar:

- **Speech states:** `default` (rest, closed lips M B P), `slight` (the lip gap of consonants), `a` (open vowel), `ee` (wide vowels E I Y), `oh` (round vowels O U W). Together they cover every vowel and consonant, so the avatar can say any word; the engine drives them from the speech clock through `mouth.open` and `mouth.form`. Each state draws visibly differently from the states it must not look like.
- **Emotions:** the six engine moods. `happy`, `hint` and `wrong` each show a face visibly different from `idle`; `idle`, `listening` and `speaking` stay quiet by design.
- **Blink and breath:** `eyes.open` and `breath` are declared and each visibly changes the drawing.
- **Mouth mechanics:** the mouth moves as `mouthMechanics` allows (below).

"Visibly" means a layer swaps its frame or fades by at least 0.1 opacity, or a vertex moves at least 0.2% of the canvas height.

Checked in the production workspace: no rig layer carries alpha noise above the generator baseline of 20/255 (`layer.alpha-noise`), and the rig follows the master: no layer draws a part the master does not show (`registration.not-on-master`), a part it lacks is listed in `absent`. Left to a person: one look at the assembled rig (baseline noise is not visible) and what the checks leave to review.

The speech states are common to every avatar; how they look and move depends on its style and mechanics:

- **`independent`** (stylized, the default): the mouth may move on its own, swap drawn shapes and change size. No further criteria.
- **`jaw`** (mechanical robots): opening the mouth moves a jaw part down, a bone keyed on `mouth.open`; a mouth that stretches the face fails.
- **`anatomical`** (realistic humans): opening the mouth drops the lower jaw by at most 15% of the `head` height, and the upper lip rises less than the jaw drops.
- **`jaw` and `anatomical`:** nothing at or above the `eyeLine` moves with the mouth, and the moving mouth stays inside the `head` rectangle.

What a mouth drawn by frame swaps shows cannot be measured from the rig, nor can these criteria be measured without `head` or `eyeLine`: they are left to review (`mouth.mechanics` findings cover only the measured failures).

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

Check an avatar for missing engine inputs, flat head turns, identical state faces, fewer than 3 mouth positions, a mouth against its declared mechanics, missing physics/parallax, or a part that leads a turn instead of trailing it (`motion.order`). Given its full atlas as PNG, it also draws the figure at the limits of its motion (a look to each side, up and down, its moods' tilt, its greeting and its own gestures) and reports where the background shows through it (`motion.limits`):

```sh
npx robla avatar-check <avatar.json> [--atlas <atlas.png>] [--json]
```

Inspect poses, state faces, and individual layers in the browser with `examples/avatar/check.html?avatar=<url>` and `examples/avatar/live.html?avatar=<url>` (served from the repo root via `node avatars/tools/serve.mjs`).

## Continuous face controls

Use `speechPose(clock)` from `robla/avatar` for independent sequence samples or
`let sample = createFaceMotion()` per live performer. Call
`sample(now, { clock, mood, turn, tilt, gazeX, gazeY, gestureAt, reduced })`
on each animation frame. Use the frame timestamp and gesture onset in monotonic
milliseconds, normalized axes from −1 to 1 and the player's word clock.
The returned pose includes bilateral weights (0–1), head angles in radians
and signed `jawLag` and `turnLag` offsets for tissue deformation. Keep
`gestureAt` fixed at the event timestamp. A single nod adds up to 0.036
radians to `pitch` and eases back to rest over 960 ms in total. Set `reduced`
to suppress spontaneous motion and gestures while retaining speech.

For a renderer that drives head rotation separately, record `yaw`, `pitch`
and `roll` from the same sample as the expression weights. Render the
expression pass with those three angles set to zero on a copy of the pose.
Apply the recorded rotation once, relative to the neutral pose, after
converting the axes and units to the target renderer's convention.

### Runtime portraits

Use `portraitPhysics(materials)` to bind a renderer’s material channels to
three-segment chains. Each material has a unique `id`, a segment `length`,
`gravity`, `stiffness`, `damping`, `wind`, horizontal `leverage` per radian of
yaw and `tilt` in degrees per radian of roll. The returned rig supplies
`describeOverrides(rig).physics` for the inspector. Its nodes and layers describe
the control bindings. Supply the surface and the view textures in the renderer.

Create one `createPortraitMotion(rig)` per performer. Sample
`tick(now, cues, aligned, manual)` with the same monotonic timestamps and gaze
targets as `createFaceMotion`. For a measured performance, supply `open` and
`press` from 0 to 1 and `form` from −1 to 1 in `aligned`. Optional yaw, pitch
and roll are in radians. Without an aligned track the mouth follows estimated
letter timing within the supplied word clock. `soundLetters(text)` returns
the letters used by this estimator and the word-based mouth controls.

Keep the same performer instance when switching between a listener and a
speaker. Supply a stable `cues.clock.turnId` for each recorded line. When the
angle source changes or playback seeks, head and gaze ease from the last
displayed pose before the material simulation runs. Speech stays on its audio
clock. Manual control and reduced motion bypass the transition.

Set `cues.yawScale` between 0 and 1 to reduce horizontal head turns for
both live targets and recorded lines. The default is 1. Eye targets and
manual inspection keep their full range.

The result includes the pose and three offsets per material, keyed by its
ID followed by 0, 1 or 2. Sample a registered weight field in the rest pose
to interpolate from a fixed point through these three responses. The optional
`manual` object overrides pose channels for inspection. Use `cues.paused` to
hold a pose for inspection and `reset()` to begin an independent performance.
When a viewer pauses a tour, keep drawing with a null speech clock and an idle
mood so the jaw relaxes and breathing, blinking and gaze continue.

For a complete WebGL 2 bust, call `loadPortraitRig(canvas, directory, signal)`
with a trailing slash on the directory. The renderer reads the registered
layers, pose atlases, fields and speech samples defined in the
[interactive portrait guide](../skills/robla/photoreal-human.md#live-review).
Set the canvas size from the returned `resolution`. Pass the current time
in milliseconds and the cast cues to `draw(now, cues)`. Call `dispose()`
when leaving the page. The editor uses the same renderer for rehearsal.
