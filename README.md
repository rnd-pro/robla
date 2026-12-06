[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org) [![ESM](https://img.shields.io/badge/ESM-only-F7DF1E?logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules) [![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)

# robla

**Write guided tours in Markdown. Place a cue next to the word it belongs to, then play the scene on your website.**

[![Watch Robla auto-focus, draw arrows and outlines, select text, scroll, and press buttons.](./assets/readme/robla-presenter.gif)](./assets/readme/robla-presenter.mp4)

Write the narration as prose and put cues beside the words that should trigger actions on the page. Robla checks the scenes and compiles them for a browser player. Start with text, then add browser speech or a recording with word timings. Node.js 20+, zero runtime dependencies.

> **Try it right now:** run `npx robla init ./my-tour` (creates a single-file zero-audio tour) or inspect [`examples/zero-audio-tour`](./examples/zero-audio-tour/scenes/en/010-quickstart/main.show.md) and [`examples/minimal-tour`](./examples/minimal-tour).

## Write the tour in Markdown

This scene is a complete text tour. The `@show` cue scrolls to and frames the diagram when the narration reaches that word.

```markdown
---
id: welcome
lang: en-US
showmd: v1
narration: text
chat: Follow a request through the system.
---

## [welcome | mode=read] Request path

<!-- @go pages/home -->Each request passes through the gateway before it reaches a worker.
The <!-- @show media/home/diagram -->diagram shows where the gateway puts the request on the queue.
```

On the page, `data-tour="media/home/diagram"` identifies the diagram. The text stays readable as Markdown, and its cues stay beside the words they refer to.

Start with a text tour, then add browser text-to-speech or recorded narration with aligned word timings.

## Scope & Architecture Boundary

```text
  .show.md scenes  (+ optional .mp3/.opus audio -> robla align -> robla manifest)
         │
         ▼
  robla check + robla rhythm --strict
         │
         ▼
  robla compile  (and optional robla export --format vtt|srt)
         │
         ▼
  Compiled presentation project JSON -> any compatible browser tour player
```

- **Robla provides:** the ShowMD v1 format, catalog reader, checker, rhythm analysis, compiler, browser player, speech timing, audio alignment and caption export.
- **Your app provides:** the page and its tour targets. The built-in presenter scrolls and draws a focus frame. Your app handles navigation and actions such as clicks.

## Quick start

Install from GitHub (or run from a local clone):

```sh
npm install github:rnd-pro/robla
```

Create a starter Markdown scene, check it and compile it:

```sh
npx robla init ./my-tour
npx robla check ./my-tour/scenes
npx robla rhythm ./my-tour/scenes --strict
npx robla compile ./my-tour/scenes --out ./my-tour/project.json
```

Open a page that contains the targets referenced in the scene and load `project.json` with the browser player. The bundled [`zero-audio-tour` example](./examples/zero-audio-tour/demo/index.html) includes a page, target elements and player setup. Edit its `.show.md` scene, compile again and reload the page to see your changes.

Or try the bundled 2-scene example (with a `details.show.md` branch) directly in this repository:

```sh
node ./examples/minimal-tour/run.mjs
```

## ShowMD v1 format

Each scene lives in `<catalog>/<locale>/<NNN-id>/main.show.md` (with an optional `details.show.md` branch). Inline HTML comments attach visual intents to the next spoken word (or wrapped phrase for `@select`):

```markdown
---
id: welcome
lang: en-US
showmd: v1
speechWait: explicit
title: Welcome
projectId: projects/demo
chat: Starting the guided product tour.
---

## [welcome | mode=read] Welcome
@audio ../../../audio/voice-demo/rev1/clips/01-welcome-abc123def456.mp3
@align ../../../audio/voice-demo/rev1/aligned/01-welcome.json

<!-- @go projects/demo -->Welcome to this interactive product tour.
Look at the <!-- @show media/demo/image/architecture -->architecture diagram right here,
and notice the <!-- @select article.demo.summary as:underline -->key workflow summary<!-- /select --> below.
```

- **One setup cue before word 0** (typically `@go <page>`) settles before narration starts.
- **Non-blocking default (`speechWait: explicit`)** runs subsequent highlights alongside speech unless marked `wait:yes`.
- **Comments are stripped** before speech hashing (`speechSha256`) and word alignment, keeping authored prose and subtitles clean.
- **Language tags** use BCP-47, for example `en-US`, `ru-RU`, `de-DE`, `es-ES` or `ja-JP`. Hosts may restrict accepted locales with `supportedLocales`.

See the full grammar, frontmatter fields, intents, and default timing budgets in [`docs/showmd-v1.md`](./docs/showmd-v1.md).

## End-to-End Authoring Workflow

1. **Draft scenes** under `<catalog>/<locale>/<NNN-id>/main.show.md` with clean spoken prose and inline cues (`@go`, `@show`, `@mark`, `@select`, `@do`, `@media`).
2. **Produce audio clips** (`.mp3` or `.opus`) outside `robla` via voice recording or your preferred TTS service.
3. **Align words** with OpenRouter ASR (`elevenlabs/scribe-v2` by default):
   ```sh
   OPENROUTER_API_KEY=... npx robla align ./01-welcome.mp3 \
     --out ./audio/voice/rev1/aligned/01-welcome.json \
     --lang en --speaker voice
   ```
4. **Build `manifest.json`** via `buildAudioManifest` (`robla/manifest`) so every clip locks its `speechSha256`, `deliverySha256`, and `alignedSequenceHash`.
5. **Gate & compile** before opening a browser:
   ```sh
   npx robla check ./scenes
   npx robla rhythm ./scenes --locale en --strict
   npx robla compile ./scenes --locale en --out ./dist/tour-project.json
   ```

## CLI Reference

| Command | Description |
|---|---|
| `robla init [dir] [--mode text\|tts\|audio] [--locale en] [--id welcome] [--force]` | Scaffold a starter catalog (`text` mode by default: 1 Markdown file, zero audio required) |
| `robla inspect <catalogDir>` | Print JSON summary of locales, scenes, narration modes, skipped folders, and catalog errors |
| `robla check <catalogDir> [--locale <loc>] [--require-audio] [--json]` | Validate catalog layout, ShowMD syntax, targets, manifest hashes, and timing windows |
| `robla rhythm <catalogDir> [--locale <loc>] [--json] [--strict]` | Analyze visual cadence (`short`, `void`, `sparse`, `pauses`, `mid-phrase`, `weak-anchor`, `backtrack`, `off-topic`, `monotony`, `repeat-target`); `--strict` exits `1` on `[important]` |
| `robla compile <catalogDir> [--locale <loc>] [--out <file>] [--require-audio] [--id <id>] [--title <title>] [--prefix <prefix>] [--speech-wait explicit\|all]` | Compile catalog scenes into presentation project JSON |
| `robla align <audioFile> --out <file> [--lang en] [--speaker default] [--model <id>]` | Transcribe an audio clip via OpenRouter and write `workspace-aligned-sequence-v3` JSON |
| `robla manifest <releaseDir> --voice <id> --locale <loc> [--catalog <scenesDir>] [--out <file>]` | Build a content-addressed `manifest.json` from `clips/` and `aligned/` |
| `robla export <alignedJsonOrShowMd> [--format vtt\|srt] [--out <file>]` | Export WebVTT (`.vtt`) or SubRip (`.srt`) captions from aligned JSON or a `.show.md` scene |
| `robla --help` / `robla --version` | Print usage or package version |

## Programmatic API

Import from `robla` or from any subpath (`robla/parser`, `robla/catalog`, `robla/align`, `robla/manifest`, `robla/check`, `robla/compile`, `robla/rhythm`). All public modules are pure ESM JavaScript documented with JSDoc.

```js
import {
  analyzeTourRhythm,
  checkShowCatalog,
  compileShowCatalog,
  formatRhythmReport,
} from 'robla';

let checked = checkShowCatalog('./scenes', {
  classifyTarget: (target, locale) => verifyHostTarget(target, locale),
});
if (checked.errors.length) {
  throw new Error(checked.errors.map((e) => `${e.file}:${e.line}: ${e.message}`).join('\n'));
}

let rhythm = analyzeTourRhythm({ root: './scenes', locale: 'en' });
process.stdout.write(formatRhythmReport(rhythm));

let compiled = compileShowCatalog({
  root: './scenes',
  locale: 'en',
  show: { id: 'product-tour', title: 'Product Tour' },
});
if (compiled.errors.length) {
  throw new Error(compiled.errors.map((e) => `${e.file}:${e.line}: ${e.message}`).join('\n'));
}
```

### Subpath Exports

| Import | Key exports |
|---|---|
| `robla` | All exports below plus `canonicalizeJson`, `sha256Hex`, `computePrefixedIntegrity` |
| `robla/parser` | `parseShowMdV1`, `readShowMdFrontmatter`, `SHOWMD_V1_INTENTS`, `SHOWMD_V1_POLICIES` |
| `robla/catalog` | `readShowCatalog`, `listCatalogShowFiles`, `SHOW_MAIN_FILE`, `SHOW_DETAILS_FILE` |
| `robla/align` | `alignClipWithOpenRouter`, `buildAlignedSequence`, `alignNarrationWords`, `estimateNarrationTimings`, `readAlignedWords` |
| `robla/captions` | `buildCaptionCues`, `formatWebVtt`, `formatSrt` |
| `robla/manifest` | `buildAudioManifest`, `validateAudioManifest`, `resolveAudioProfile`, `SUPPORTED_AUDIO_PROFILES` |
| `robla/check` | `checkShowCatalog`, `checkShowMdScene`, `localeFromLang` |
| `robla/compile` | `compileShowCatalog`, `readSceneMedia`, `DEFAULT_COMPILE_TIMING`, `COMPILED_PROJECT_SCHEMA` |
| `robla/rhythm` | `analyzeTourRhythm`, `formatRhythmReport`, `DEFAULT_RHYTHM_RULES` |
| `robla/logo` | `createRoblaLogo`, `randomRoblaLogoDesign`, `buildRoblaLogo`, `ROBLA_LOGO_VIEWBOX` |

## Browser Player

`robla/player` plays a compiled project in the browser with no dependencies. By default every turn is timed with the same estimate the compiler uses, so the cue order matches `check`. For recorded narration, pass `timings` (word times from each aligned sequence, via `timingFromAlignedSequence`) and a `createMediaClock` with one clip URL per turn: the tour then follows the real audio clock. For browser TTS, pass `createSpeechClock({ timeline: buildTimeline(project) })` as `clock`: it speaks each turn with `speechSynthesis` and uses word `boundary` events for timing. Limits: seeking restarts the turn it lands in, and the rate applies from the next turn.

```js
import { createTourPlayer, createDomPresenter, mountTourPanel } from 'robla/player';

const project = await (await fetch('/tour/compiled.json')).json();
const player = createTourPlayer({ project, presenter: createDomPresenter(), onEvent: (type, detail) => {} });
mountTourPanel(player);
```

When a scene has a `details.show.md` branch, the panel shows its `actionLabel` while that scene is playing. Selecting it calls `player.enterBranch(branchId)`. The branch plays once and returns to the start of the next main scene and pauses. If the parent was the final scene, the main tour stays at its end. For recorded branch narration, pass a clock for each branch in `branchClocks`, keyed by branch ID.

A cue starts `leadMs` before its anchor word, so the gesture is under way when the word is spoken; the scene setup cue therefore delays its turn's narration (`turn.leadInMs`). `createDomPresenter` draws focus frames and scrolls; other cues (navigate, click, select) are delivered to `onEvent` for the host to handle. Regenerate the demo project with `robla compile examples/zero-audio-tour/scenes > examples/zero-audio-tour/compiled.json`.

### Narrated tours and video

`robla/player/recording` plays a recorded tour with the robot presenter: cues, captions and mouth all follow the position of the narration audio, and the sounds of the gestures are synthesized as the presenter makes them. Do not record the picture first and add a voice afterwards: the mouth and the sounds cannot follow a track the player never heard.

1. Synthesize or record the narration (outside `robla`), measure its word times (`robla align`), and reference both files in the scene with `@audio` and `@align`.
2. `robla compile <scenes> --require-audio` writes the project.
3. Create the tour, then call `recordNarratedTour` from a click. The browser asks for the current tab with tab audio and returns the video as a `Blob`.

```js
import { createNarratedTour, recordNarratedTour } from 'robla/player/recording';

const tour = createNarratedTour({
  project,
  recordings: { [turnId]: { url, alignment } },
  anchor: document.querySelector('#dock'), // where the robot's arm starts
  onClick: (target) => target.click(),     // a click cue only draws the press
});
const video = await recordNarratedTour(tour);
```

Word times are matched back to the authored text, so captions never show recognizer spellings, and a recording that does not match the script (under 80% of its words heard) is refused. A complete page is in [`examples/narrated-tour`](./examples/narrated-tour). Limits: `wait:yes` does not pause recorded narration, and `@go` navigation is left to the host.

To have an avatar perform the tour instead of the robot, pass the same `avatarAdapter` as lessons (`createSkeletalAvatar` or any object with `setState`, `setSpeechClock`, `onCue`, `onCueEnd`):

```js
const tour = createNarratedTour({ project, recordings, anchor, avatarAdapter: avatar });
```

The robot's arm becomes a free wand, and the avatar gets the speech clock, its state (`speaking` or `idle`), and each gesture (`scroll`, `focus`, `click`, `select`, `marker`) with its control, then `onCueEnd` when the gesture's time is over. The page owns the avatar: it draws its own captions from `tour.player.subtitle()`, and disposes the avatar itself. With `robotPerforms: (turnId) => boolean` the robot and the avatar take turns, one on stage at a time, and `onPerformer` tells the page whom to show; with `together: true` both stay on stage, each making the gestures of its own turns (the avatar with the wand), and the avatar listens during the robot's; `wandInk` colours the wand's marks so they read as the avatar's. While the robot speaks the wand rests: it is hidden and its marks stay. While the avatar speaks, the robot's face counts the time it waits, and while the tour is paused (or not started) its face shows a play sign: a click on the robot plays. The performer on stage draws on the top layer, so a new mark is never under an older one. `marks: 'turn'` (the default with `together`) fades the marks of earlier turns out at the next turn's first gesture other than a scroll, so a question stays up until the answer starts; `marks: 'keep'` leaves them until the page scrolls. A recording with `live: true` (or `live: { voice }`, a `speechSynthesis` voice name) is spoken by the browser as the tour plays, so live and pre-recorded voices can mix in one tour; its `alignment` times the line, and its `url`, if given, plays when the browser cannot speak and in `recordNarratedTour`, since a tab capture does not carry the browser voice. A presenter cursor fades its own marks with `fadeAccumulatedAnnotations({ durationMs })` (400 ms by default, `PRESENTER_MARK_FADE_MS`). A scene with `setupWait: none` in its front matter plays its first command with its first word instead of holding the narration, for dialog scenes on one screen. A scene's `persona` names its performer: gesture overlaps are checked per performer, and the compiled turn carries it, so `robotPerforms` can read it (`examples/dialog-tour/`). The complete demo is `examples/narrated-tour/index.html`.

## Lessons and Voice

`robla/lesson` runs interactive lessons: `parseShowMd` / `parseCourseGraph` read the lesson format (course graph, pages, narration modes), `resolveSemanticTarget` finds page targets, `createStrokeEngine` draws strokes, and `createShowMdRuntime` plays a lesson with the presenter cursor from `robla/player/visual`. `robla/voice` holds speech and voice input: `createSpeechEngine` (browser TTS with word timing and aligned audio), `prepareSpeech`, `createVoiceListener`, `matchVoiceIntent` and `matchAnswer`. `robla/lesson` re-exports `robla/voice`.

## Avatars

`robla/avatar` holds the show's avatars. The default is the round robot presenter (with the pointer from `robla/player/visual`); `robotPortraitMarkup()` draws its head for a chooser. `mouthOpenForClock`, `mouthFormForState` and `mouthTongueForClock` turn the speech clock's word times into mouth movement.

`createSkeletalAvatar` draws a layered 2D avatar in the `robla-avatar-v2` format on a WebGL2 canvas, without dependencies. It breathes, blinks and drifts at rest, turns its head and eyes towards `lookAt(x, y)`, swings its hair on physics chains, its mouth follows the speech clock, it pauses off screen and resizes with its canvas, and the returned object fits `createShowMdRuntime({ avatarAdapter })`. A cue (`onCue`) turns the head and eyes to the control. In a rig that declares `arm.r` (and `arm.r.wave` for the wrist), a greeting or goodbye in the speech ("hi", "hello", "hey", "bye", "goodbye", "привет", "здравствуйте") raises an open hand. Each state also poses the hands through `arm.l.wave` and `arm.r.wave`, where the rig declares them: out to the sides when `happy`, one hand out on a `hint`, drawn in towards the body while `listening`, with a small beat while it speaks. In a narrated tour a scene's `mood` front matter (for example `happy` or `hint`) is the avatar's state during that line. `view: { x, y, width, height }` (in the avatar's canvas units, default its whole canvas) is the region shown: a larger one leaves room for hands and hair that move past the canvas edges, and one that ends above the bottom sinks the figure into the page's edge. `setView(view)` changes the region later, for example to let a canvas cover the whole page and keep the figure where the layout puts it.

```js
import { createSkeletalAvatar, loadAvatar } from 'robla/avatar';

const avatar = createSkeletalAvatar({ canvas, ...(await loadAvatar('/avatar/avatar.json')) });
avatar.setSpeechClock(() => speech.getClock());
avatar.lookAt(0.4, -0.2); // x and y in -1..1 from the avatar's centre; null looks ahead
avatar.setParameter('blush', 0.8);
```

An avatar with atlas `variants` loads the image that fits its size on screen. `loadAvatar(url, { pixelsPerUnit })` takes the device pixels per canvas unit (a number, or a function of the parsed avatar) and picks the least dense image that still has a texel for each of them and stays within the device's largest texture side; without it, the densest that fits. The choice is made once, at load; `pickAtlas(avatar.atlas, { pixelsPerUnit, maxTextureSize })` is the same rule on its own. An atlas served from another origin needs CORS headers.

An avatar is `avatar.json` plus an atlas image. The file is a tree and a set of layers:

- `canvas` and `atlas` (`file`, `width`, `height`; for several image sizes also `density`, texels per canvas unit, and `variants`, smaller copies of the same atlas with their own `file`, `width`, `height` and `density`); `parameters` (`{ id, min, max, default, keys? }`). `keys` are the values where the rig holds a keyform; they default to `[min, max]`. The avatar itself drives `breath`, `eyes.open`, `mouth.open`, `mouth.form` (from the vowels while it speaks), `head.yaw`, `head.pitch`, `head.roll`, `body.yaw`, `gaze.x`, `gaze.y`, the outputs of its physics, and the face of its state when they exist: `setState('happy' | 'hint' | 'wrong' | 'listening' | 'idle')` eases `eyes.smile`, `brows.y`, `brows.angle`, `mouth.form` and the head tilt into that state's expression.
- `nodes` form a tree (`parent`). A **bone** (`pivot`, `keyforms`) rotates, moves and scales its children; a keyform is `[angle, x, y, scaleX, scaleY]`. A **warp** (`rect`, `grid`) moves the points inside its rectangle by a smooth (Catmull-Rom) blend of its grid offsets, so a bent lock follows a curve. A **turn** node (`center`, `radius`, `depth`, `yaw`, `pitch`, `angle`) turns the points under it on an ellipsoid: the middle moves furthest, the edges stay, layers with a larger `depth` (nose, fringe) move further and layers with `depth < -1` (back hair) move the other way, so the head turns by parallax without redrawn views. Keyforms are multilinear over `axes`, so two parameters can drive one node. A child node deforms in its parent's rest space, before the parent moves it.
- `physics` (`{ id, inputs, chain, outputs }`): a chain of point masses (`segments`, `length`, `direction`, `gravity`, `stiffness`, `damping`, `wind`) hangs from an anchor that the `inputs` move (`x`, `y`) or turn (`angle`). It is integrated at a fixed step, and each output writes the angle (or sideways offset) of one segment into a parameter, usually the axes of a warp that bends a lock of hair.
- `parallax` (`{ id, axes, keyforms }`): inner parallax. Each keyform is an offset `[dx, dy]` in canvas units over the entry's axes (usually the head turn and tilt, a lock's physics sway, the breath). A layer with `parallax: { id, weights }` moves each rest vertex by its own weight (0..1) times that offset, before the node tree moves it, so the strands and folds of one layer shift further than its flat areas when the avatar moves.
- `layers` (`{ id, parent, order, mesh, rect, frames, bind?, frameSwitch?, orderSwitch?, opacity?, blend?, clip?, parallax? }`): `orderSwitch` moves a layer to another draw order by a parameter (for example, a side lock that goes behind the face on a wide turn); the mesh is a `grid` over `rect` or explicit `vertices` and `triangles`; `frames` are atlas rectangles and must include `default`; `frameSwitch` picks a frame by a parameter; `opacity` has keyforms; `blend` is `normal`, `multiply`, `screen` or `add`; `clip` names another layer whose alpha masks this one (soft edge); `bind` is a list of `[node, weight]` pairs that skin the layer over several nodes; a weight is one number for the whole layer or one weight in 0..1 per vertex (each vertex's shares are normalised to 1), so a limb can follow the torso at the shoulder and its own bone further down. In a rig for `robla avatar-pack` a per-vertex share may be written as a gradient down the layer, `{ fade: [from, to] }` (1 above `from`, 0 below `to`, fractions of the layer's height), `{ grow: [from, to] }` or both at once (a band: one segment of a limb between two joints), as `{ near: [x, y, r0, r1] }` (1 within r0 canvas units of a point, 0 beyond r1), or as `'rest'` (what the layer's other gradients leave), and the packer writes the weights.

`validateAvatar(avatar)` returns `{ valid, errors, warnings }`: errors make the rig unusable (`createRig` throws), warnings name ignored keys and atlas frames closer than 2 px. `createRig` evaluates a rig and `createPhysics` runs the chains, both without a DOM.

Skins are expected to be raster, for example generated layer by layer. `robla avatar-pack <rig.json> <skinDir> --out <dir> [--scale 2]` (or `packAvatar` and `readSkin` from `robla/avatar/pack`, Node only) takes one full-canvas PNG per layer frame (`<layer>.png`, `<layer>@<frame>.png`, at the rig's canvas size times `scale`), each drawn whole, hidden parts included. It crops every layer to its alpha (the frames of a layer share one rectangle), gives it a mesh that follows the silhouette and is dense enough to bend smoothly, packs the frames into `atlas.png` with an 8 px gap and writes the rig's layers to point at it; nodes, parameters, physics, parallax and switches are kept. A layer of the rig with `parallax: { id, root? }` gets a denser mesh and its `weights` from its own contrast: lines inside it (strands, folds) weigh most, flat areas and the silhouette little, and `root` `[from, to, floor]` grows the weight down the layer from `floor` above `from` to full below `to` (fractions of its height), so the roots of hair and the seams of clothing stay. The renderer premultiplies the atlas when it uploads it and mipmaps it, so transparent edges get no fringes and a large atlas drawn small stays smooth.

Check an avatar before showing it: `robla avatar-check <avatar.json> [--json]` (or `checkAvatar` from `robla/avatar`) reports every parameter the engine drives that the avatar does not declare or does not visibly use, a head turn that moves its layers at fewer than 4 depths, a `happy`, `hint` or `wrong` face that looks like `idle`, fewer than 3 mouth positions and missing physics or inner parallax; it exits with 1 while anything remains. Then look at `examples/avatar/check.html?avatar=<url of avatar.json>` (served from the repository root): the poses, the state faces and every layer alone; `examples/avatar/live.html?avatar=<url>` plays it through the tour inputs (mouse look, states, speech). `node avatars/tools/serve.mjs` serves the repository for both.

## Logo

`robla/logo` draws the robla logo in the browser: the robot mark and the word "robla", each letter from a pool of open fonts (SIL Open Font License) shipped as outlines, so no font loads. The weight alternates light and bold from the second letter, the air between letters follows the white inside their fonts, letters never touch, and every design fits the same box (`ROBLA_LOGO_VIEWBOX`, 244 by 84).

```js
import { createRoblaLogo } from 'robla/logo';

const logo = createRoblaLogo(document.querySelector('#logo'));
logo.next(); // a new random design
```

On mount, and on `next()`, the letters flip through random fonts and stop one by one while the two connectors orbit the disc (skipped under `prefers-reduced-motion`). Options: `mode` (`free`, `pair`, `one`), `tilt`, `jitter`, `air`, `gap`, `intro`, `random`. Colours follow `--robla-logo-ink` and `--robla-logo-paper`. `scripts/build-logo-glyphs.py` rebuilds `src/logo/glyphs.js` from the fonts; the example is `examples/logo/`.

## Agent Skill

`robla` ships a standalone agent skill at [`skills/robla/SKILL.md`](./skills/robla/SKILL.md) covering ShowMD v1 authoring, deictic media cues, authored-vs-TTS separation, OpenRouter ASR alignment, audio manifests, rhythm checks, and host player integration contracts.

```sh
npx skills add rnd-pro/robla
```

## Documentation

- [Minimal Tour Example](./examples/minimal-tour/README.md) — offline 2-scene example with detail branch and runnable script.
- [ShowMD v1 Format](./docs/showmd-v1.md) — directory layout, frontmatter fields, intents, timing budgets, and audio checks.
- [Agent Skill (`skills/robla/SKILL.md`)](./skills/robla/SKILL.md) — authoring, alignment, validation, and player integration rules for coding agents.
- [llms.txt](./llms.txt) — resource map and package boundaries for coding agents.
- [Changelog](./CHANGELOG.md) — release history and notable changes.

## License

MIT © [RND-PRO.com](https://rnd-pro.com)

## Related Projects

- [symbiote-ui](https://github.com/rnd-pro/symbiote-ui) — Web Components, presenter cursor, alignment runtime, and WebMCP descriptors.
- [symbiote-workspace](https://github.com/rnd-pro/symbiote-workspace) — presentation authoring schema, timeline projection, and portable workspace configs.
- [symbiote-engine](https://github.com/rnd-pro/symbiote-engine) — composable backend execution graphs and local media providers.
- [jsda-kit](https://github.com/rnd-pro/jsda-kit) — ESM static generation and SSR toolkit.
- [Symbiote.js](https://github.com/symbiotejs/symbiote.js) — standards-first reactive Web Components framework.

Made with ❤️ by the RND-PRO team
