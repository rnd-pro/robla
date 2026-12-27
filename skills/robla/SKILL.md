---
name: robla
description: >
  Author, validate, align, compile, and rhythm-check ShowMD v1 guided tours
  with robla. Covers ShowMD v1 scene syntax, directory catalogs, non-blocking
  speechWait choreography, deictic media cues, authored-vs-TTS separation,
  OpenRouter word-level ASR alignment, format-neutral content-addressed audio
  manifests (.mp3 and .opus), static rhythm checks, host player integration
  (BCP-47 locale matching, playbackRate synchronization, and shared-page
  routing), and building, packing, and checking 2D skeletal avatars
  (`robla avatar-pack`, `robla avatar-check`), including driving the avatar
  production editor over MCP. Use when building narrated web walkthroughs,
  interactive product demos, ShowMD audio pipelines, or 2D avatars.
license: MIT
metadata:
  author: rnd-pro
  version: "1.0"
---

# robla — Guided Tour Authoring Skill

`robla` compiles **ShowMD v1** Markdown scenes into guided web tours (`text`, `tts`, or word-aligned `audio`), plays them in the browser, and packs/checks WebGL2 2D skeletal avatars.
Audio synthesis and host DOM rendering stay outside build-time compilation.

## Catalog Layout

Store one scene per numbered folder under a locale directory:

```text
<catalog>/
  <locale>/
    010-overview/
      main.show.md
      details.show.md   # optional branch
    020-architecture/
      main.show.md
```

- Order folders with a numeric prefix (`NNN-<id>`). The suffix after `NNN-`
  must match frontmatter `id`.
- Folders prefixed with `_` and scenes with `draft: true` are skipped during
  discovery and compilation.

## ShowMD v1 Scene Format

```markdown
---
id: architecture
lang: en-US
showmd: v1
speechWait: explicit
title: Architecture
projectId: docs/architecture
chat: Reviewing the service topology.
---

## [architecture | mode=read] Architecture
@audio ../../../audio/voice/<revision>/clips/02-architecture-<sha>.mp3
@align ../../../audio/voice/<revision>/aligned/02-architecture.json

<!-- @go docs/architecture -->Requests enter through the gateway.
<!-- @show media/architecture/image/topology -->This diagram shows how queues and workers connect.
<!-- @select article.architecture.queues as:underline -->Bounded retry queues<!-- /select --> isolate slow workers.
```

### Frontmatter

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique scene ID matching folder slug after `NNN-` |
| `lang` | yes | BCP-47 language tag (`en-US`, `ru-RU`, `es-ES`) |
| `showmd` | yes | Grammar version (`v1`) |
| `chat` | yes | Short status line shown in the host chat when the scene starts |
| `narration` | no | `text` (default when no `@audio` is present), `tts` (browser/runtime TTS), or `audio` (requires `@audio` and `@align`) |
| `speechWait` | no | `explicit` (default: cues run alongside speech unless `wait:yes`) or `all` (pause speech before cues unless `wait:no`) |
| `setupWait` | no | `none`: the scene's first command plays with its first word instead of holding the narration until it is done (dialog scenes on one screen) |
| `persona` | no | The scene's performer (for example `host` or `robot`); gesture overlaps are checked per performer (with a `@cast`: the robot's hand and the members' one wand), and the player can give each performer its own turns |
| `mood` | no | The performer's emotion during the scene (`happy`, `hint`, `wrong`, `listening`); an avatar shows it on its face and hands |
| `title`, `period`, `projectId` | no | Card metadata consumed by host UI |
| `actionLabel` | if `details.show.md` exists | Button label to open the optional detail branch |
| `act` | no | Dialogue act tag (`explain` by default) |
| `draft` | no | `true` excludes the scene from compilation |

### Inline Commands

```text
<!-- @intent target [argument] [key:value ...] [policy:required|optional] -->
<!-- @select target [as:underline] [key:value ...] -->spoken phrase<!-- /select -->
```

- **Exactly one command before the first spoken word** defines scene setup
  (typically `@go <page>`) and settles before narration starts.
- All later commands bind to the next spoken word (or wrapped `@select` phrase)
  and are stripped before speech hashing and alignment.
- Supported intents: `@go`, `@show`, `@mark`, `@select`, `@do`, `@media`.
- Wait modifiers: `wait:no` (parallel with speech) and `wait:yes` (pause speech
  until the cue settles).
- Marker shapes (`@mark`): `oval`, `arrow`, `underline`, `route`,
  `parallel-route`, `number`.
- Media options (`@do`, `@media`): `frames` (comma-separated integers), `final`,
  `hold` (ms), `mode` (`gallery`, `spinner`, `video`, `play`, `pause`, `focus`),
  `play:settle`, `safe`, `actions`, `persistent`, `until:turn-end`.

## Narration & Choreography Rules

### Non-Blocking Flow

- Default to `speechWait: explicit` so narration runs continuously while visual
  highlights animate in parallel.
- Reserve blocking waits for the single setup command before word 0 and explicit
  `wait:yes` cues where a visual state must settle before the next phrase.
- Avoid `speechWait: all` unless a mechanical stop-and-go cadence is explicitly
  desired.

### Deictic Media Cues vs Silent Highlights

| Visual action | Spoken cue required? | Pattern |
|---|---|---|
| Text emphasis (`@select`, `@mark` underline/oval) | No | Anchor silently on the matching spoken phrase |
| Metadata / dates / badges (`@mark`) | No | Silent visual cue on scene entry |
| Static visual (`@show` diagram, illustration, screenshot) | Yes | Weave a natural pointer into the sentence ("This diagram shows...") |
| Interactive media (`@media` gallery, slideshow, 360 viewer, video) | Yes | Introduce naturally right before or as the viewer opens |

- Vary visual openings across consecutive scenes.
- Never read robotic stage directions aloud ("First let us open the gallery.
  Next we look at frame two.").
- Verify every target ID, article block anchor, and media asset in the host
  registry before drafting narration. Never reference unverified visuals as
  currently visible.

### Episode Autonomy & Clean Authored Copy

- Keep each topic or feature as an autonomous episode (typically 30–45 s) that
  delivers its core value without relying on hidden detail branches.
- Keep `.show.md` narration and subtitles in clean canonical orthography.
- Apply TTS-only pronunciation overrides, stress hints, and expressive tags
  exclusively in the external TTS synthesis layer — never commit `[pause]`,
  mood tags, or phonetic hacks into `.show.md` files or subtitles.
- When cloning a voice across a tour, lock one clean trimmed reference clip and
  delivery preset across all scenes, and listen to every synthesized take before
  alignment.

## Audio Alignment & Content-Addressed Manifests

Audio synthesis stays outside `robla`. Feed finished `.mp3` or `.opus` clips
into `robla/align` and `robla/manifest`:

1. **Word alignment (`robla/align`)**:
   - `alignClipWithOpenRouter` calls OpenRouter
     `/api/v1/audio/transcriptions` (`verbose_json`, word timestamps, defaulting
     to `elevenlabs/scribe-v2`).
   - `buildAlignedSequence` normalizes ASR output into
     `workspace-aligned-sequence-v3` with RFC 8785 integrity hashes.
   - Real ASR providers can emit zero-length (`startMs === endMs`) or
     overlapping word spans; `buildAlignedSequence` enforces strict monotonic
     ordering (`0 <= priorEndMs <= startMs < endMs <= durationMs`).
   - For recorded `audio` scenes, never fabricate word timestamps from character
     counts (always use ASR alignment), and never copy raw ASR transcript strings
     into visible subtitles (`compileShowCatalog` keeps clean authored words as
     subtitles). For `text` and `tts` scenes without audio files, `robla` uses
     `estimateNarrationTimings` for static checks, rhythm analysis, and caption export.
2. **Audio manifests (`robla/manifest`)**:
   - Supports `.mp3` (`mpeg-mp3-v1`, `audio/mpeg`) and `.opus`
     (`ogg-opus-mono-48khz-48kbps-voip-v1`, `audio/ogg`).
   - `buildAudioManifest` computes `revision` and `releaseId` as the SHA-256 of
     the canonical manifest projection (excluding `releaseId` and `revision`),
     records per-clip `speechSha256` and raw audio `deliverySha256`, and returns
     a deterministic `selector`.
   - `validateAudioManifest` verifies schema version, canonical projection hash,
     filename conventions (`clips/*-<sha>.(mp3|opus)`, `aligned/*.json`), and
     positive durations.
   - Treat accepted release directories as immutable; publish a new revision
     directory and swap the selector atomically instead of overwriting in place.

## CLI & Programmatic API

### CLI Commands

```sh
npx robla init ./my-tour [--mode text|tts|audio]
npx robla inspect ./scenes
npx robla check ./scenes [--locale en] [--require-audio] [--json]
npx robla rhythm ./scenes [--locale en] [--json] [--strict]
npx robla compile ./scenes [--locale en] [--out ./project.json] [--require-audio]
npx robla manifest ./audio/voice/rev1 --voice voice --locale en [--catalog ./scenes]
npx robla export ./aligned/01-intro.json --format vtt --out ./01-intro.vtt
npx robla avatar-pack ./rig.json ./skin --out ./avatar [--scale 2]
npx robla avatar-check ./avatar/avatar.json [--json]
OPENROUTER_API_KEY=... npx robla align ./clip.mp3 --out ./aligned/01-intro.json --lang en --speaker main
```

### Subpath Exports

| Import | Key exports |
|---|---|
| `robla` | All exports below |
| `robla/parser` | `parseShowMdV1`, `readShowMdFrontmatter`, `SHOWMD_V1_NARRATION_MODES` |
| `robla/catalog` | `readShowCatalog`, `listCatalogShowFiles` |
| `robla/align` | `alignClipWithOpenRouter`, `buildAlignedSequence`, `alignNarrationWords`, `estimateNarrationTimings`, `readAlignedWords` |
| `robla/captions` | `buildCaptionCues`, `formatWebVtt`, `formatSrt` |
| `robla/manifest` | `buildAudioManifest`, `validateAudioManifest`, `resolveAudioProfile`, `SUPPORTED_AUDIO_PROFILES` |
| `robla/check` | `checkShowCatalog`, `checkShowMdScene`, `localeFromLang` |
| `robla/compile` | `compileShowCatalog`, `readSceneMedia`, `DEFAULT_COMPILE_TIMING` |
| `robla/player` | `createTourPlayer`, `createDomPresenter`, `createMediaClock`, `createSpeechClock` |
| `robla/player/recording` (browser) | `createNarratedTour` (`avatarAdapter`, `robotPerforms`, `together`, `wandInk`, `marks`, `live`), `loadRecordings`, `recordNarratedTour`, `createAvatarBridge` |
| `robla/components` (browser, peer `@symbiotejs/symbiote`) | `<robla-player>` (`src`, `player`, `narrate()`), `<robla-captions>`, `<robla-avatar>`, `<robla-logo>`; labels from `robla/components/labels` ([docs/components.md](../../docs/components.md)) |
| `robla/avatar` | `createSkeletalAvatar`, `loadAvatar`, `fitAvatarHead`, `measureStance`, `pickAtlas`, `validateAvatar`, `checkAvatar` |
| `robla/avatar/layout` | `placeAvatar`, `standAvatar`, `standAvatarPlacement`, `resolvePlacement`, `fitAvatarHead`, `avatarEyes` (placement without the engine) |
| `robla/avatar/pack` | `packAvatar`, `readSkin` |
| `robla/rhythm` | `analyzeTourRhythm`, `formatRhythmReport`, `DEFAULT_RHYTHM_RULES` |

Default compile budgets (`DEFAULT_COMPILE_TIMING`): `select` (`gestureDurationMs: 1000`, `leadMs: 1250`), `markerGestureMs` (`oval: 3200`, `parallel-route: 3200`, `underline: 2000`, `arrow: 2000`, `route: 2000`, `number: 1200`), and `scroll` (`gestureDurationMs: 1000`, `leadBeforeGestureMs: 1200`). Override via the `timing` option when a host presenter needs custom durations.

### Programmatic Workflow

See [`examples/minimal-tour/run.mjs`](../../examples/minimal-tour/run.mjs) for a runnable offline example.

```javascript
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

let compiled = compileShowCatalog({
  root: './scenes',
  locale: 'en',
  show: { id: 'product-tour', title: 'Product Tour' },
  computeCellHashes: (project) => computeHostCellHashes(project),
  validateProject: (project) => validateHostProject(project),
});

if (compiled.errors.length) {
  throw new Error(compiled.errors.map((e) => `${e.file}:${e.line}: ${e.message}`).join('\n'));
}

let rhythm = analyzeTourRhythm({ root: './scenes', locale: 'en' });
process.stdout.write(formatRhythmReport(rhythm));
```

## Validation & Rhythm Gates

Run both gates before browser testing:

1. **Static validation (`checkShowMdScene`)**:
   - Verifies ShowMD v1 syntax, pluggable host target resolution, cross-page
     `@go` transitions, `speechSha256` match against `manifest.json`, alignment
     coverage (`minAlignedShare`, default `0.75`), and gesture spacing
     (`minGestureWindowMs`, default `800`).
   - Also validate frontmatter `act:` (`dialogueAct`) when the host requires specific act tags.
2. **Rhythm audit (`analyzeTourRhythm`)**:
   - Reports `short`, `void`, `sparse`, `pauses`, `mid-phrase`, `weak-anchor`,
     `backtrack`, `off-topic`, `monotony`, and `repeat-target` (including nested
     same-zone targets such as `section.row.value` followed by `section.row`,
     plus optional host `resolveZone` grouping).
   - A scene's last cue counts until the next scene's first cue on another
     target; pressing one control again (`@do`) is a step, not a repeat.
   - Resolve all `[important]` findings before accepting a tour.
3. **In the avatar editor (stage S8)**: link the tours that use the character
   (`robla_tour_link`) and run both gates with `robla_tour_check`. Findings
   are the catalog checks `tour.valid` and `tour.rhythm.<kind>`, judged with
   the project's severities and waivers like the avatar's own findings.

## Host Player Integration Contract

When wiring compiled `robla` output into a browser player:

- **Components first:** on a page, use `<robla-player>` (with `narrate()` for
  recorded tours), `<robla-captions>`, `<robla-avatar>` and `<robla-logo>`
  from `robla/components` ([docs/components.md](../../docs/components.md)),
  linked by a shared `ctx`. Give their text through `label-<key>` attributes
  (or `applyLabels` with `ROBLA_LABELS_EN`) and their look through
  `--robla-*` custom properties. Reach for the engine (`createTourPlayer`,
  `createNarratedTour`, `createSkeletalAvatar`) only for what the components
  do not cover, and hand its objects to them (`player`, `avatarAdapter`).
- **Narrated video:** record with `robla/player/recording` from a finished,
  word-aligned narration (see `examples/narrated-tour`). Never dub a silent
  screen recording: mouth, captions and gesture sounds follow only audio the
  player is playing. A `@do click` cue clicks its control; the page undoes it on
  `robla-undo`, which the tour sends when it seeks back (`docs/player.md`).
- **Cue lead:** a cue starts `timing.leadMs` before its anchor word.
- **BCP-47 locale matching:** Compare locales by primary subtag
  (`localeFromLang('ru-RU') === 'ru'`), never raw string equality against short
  codes.
- **Playback rate synchronization:** Set `playbackRate` and
  `defaultPlaybackRate` when acquiring audio elements, update both active
  aligned media and active speech media on speed changes, and re-apply the rate
  after `media.load()` and on `play` / `loadedmetadata` events so browser resets
  or scene transitions never drop playback back to `1x`. Keep any default speed
  explicit and consistent across locales.
- **Shared-page & flyover routing:** Prefer a scene's setup navigation target
  over mid-speech flyover `@go` hops when resolving canonical scene/share URLs,
  and allow multiple consecutive scenes to share one host page without failing
  with ambiguous-route errors.
- **Delivery & verification:** Serve audio clips over HTTP Range (`206 Partial
  Content`, accurate `Content-Type` and `Content-Range`). Verify audio headers
  and SHA-256 digests directly in Node.js (no local `ffmpeg` requirement for
  `.mp3`/`.opus` byte verification). Confirm initial page load requests zero
  audio until the user starts the tour.

## Common Mistakes

- **Putting multiple commands before word 0** — compilation requires exactly
  one setup command before the first spoken word.
- **Forgetting `@go <page>` before a cross-page target** — `checkShowMdScene`
  rejects cues targeting another page without an explicit transition.
- **Editing `.show.md` prose without updating the manifest** — `speechSha256`
  mismatch fails static checks until the affected clip is re-recorded and
  re-manifested.
- **Copying raw ASR transcripts into subtitles** — always keep clean authored
  words as subtitles and use ASR output strictly for word timing.
- **Checking raw `lang === 'ru'` in the player** — frontmatter uses BCP-47 tags
  (`ru-RU`); normalize via primary subtag.
- **Overwriting an accepted audio revision in place** — always publish a new
  content-addressed revision directory and update the release selector.

## Building a skeletal tour character

1. **Performance Contract (Default + Semantic Groups):**
   - Every tour character implements the default vocabulary: 5 mouth shapes (`default`, `slight`, `a`, `ee`, `oh`), standard moods (`idle`, `listening`, `speaking`, `happy`, `hint`, `wrong`), and base gestures (`arm.r`, `arm.r.wave`, `arm.l.wave`, `head.*`, `gaze.*`, `brows.*`, `eyes.*`).
   - The base standard, one minimum for every avatar whatever its style (`baseLevel` in `robla/avatar`, `base.report` in the editor, details in docs/avatars.md "Base standard"): each of the 5 visemes (speech states covering every vowel and consonant) must show its own mouth; `happy`, `hint` and `wrong` must each change the face (`idle`, `listening` and `speaking` are quiet by design); `eyes.open` (blink) and `breath` must visibly move; the mouth moves as the avatar's `mouthMechanics` allow; in the workspace no layer has alpha noise above 20/255 and the rig follows the master; one look at the assembled rig is left to a person.
   - The speech states are common; how they look and move follows the style. `mouthMechanics`: `independent` (stylized, the default: the mouth may move on its own), `jaw` (a mechanical robot: opening moves a jaw part, a bone keyed on `mouth.open`), `anatomical` (a realistic human: the lower jaw drops within 15% of the head height, the upper lip rises less). For `jaw` and `anatomical`, nothing at or above `eyeLine` moves with the mouth and it stays inside `head`. Declare the mechanics the character has; a mouth drawn by frame swaps, or a rig without `head`/`eyeLine`, leaves those criteria to review. `robla avatar-check` reports a measured failure as `mouth.mechanics`.
   - A character without brows still needs those three faces: give it closed mood mouths (`head.flat` for `hint`, `head.frown` for `wrong`, with `bipedRig({ closedMoodMouths })`), keyed on the moods' brow angle.
   - Anything beyond the base level is an optional extension: custom moods (`moods`) and custom gestures. **Custom gestures:** `gestures.custom` in avatar.json names timed motions of the avatar's own inputs, `{ [name]: { durationMs, tracks: { [input]: [[time, value], ...] } } }` (times are shares of the duration from 0 to 1, values within the input's bounds, eased between keys), played on demand with `playGesture(name)` of the skeletal avatar (`gestures()` lists them). `baseLevel` lists them as extensions, and `robla avatar-check` reports a gesture that moves nothing visible (`gesture.flat`). A part only a gesture moves, as a gauge's needle (`dial.needle` with `anchors.dial: { pivot, sweep }` in `bipedRig`, turning about its hub by `sweep` degrees as its input goes from 0 to 1), is cut from the master's art so the rest pose stays the master.
   - Author `.show.md` using character-agnostic semantic groups (`greeting`, `explain`, `emphasis`, `celebrate`, `thinking`, `skeptical`); each avatar maps those groups to its own sequence of facial parameters, limb motion, and `frameSwitch` hand poses (e.g. `default` fist / `point` / `horns`).
2. **Reference Lineage & Masks:**
   - Derive structural bases (`torso`, `head`, `arms`, `eyewear`) and maps (`depth.png`, `mass.png`) directly from `master.png`.
   - Derive mouth variants (`head-slight`, `head-a`, `head-ee`, `head-oh`) from the canonical `head.png` (never `master.png`) and blend them into `head.png` with an AI-generated `mouth-mask.png` via `blendByMask` so outer fur/hair/skin stays pixel-identical during speech.
   - Separate accessories, far temples/straps (`eyewear.far` behind `head` with root overlap so 3/4 head turns reveal/bridge the gap cleanly), foreground hands (`arm.r.front` / `arm.l.front`), clean brows, and effects via the image model. Never fake layer separation with pixel boxes or polygons; a colour cut (`solidRegion`) is only for a flat piece of one colour that its base shows whole (see Separating pieces).
   - Use parametric contour masks in `avatars/tools/cut.mjs`: `featherMask` + `maskLayer` on a binary part mask for soft foreground overlaps (e.g. `snout` in front of an eye), and `perimeterMask(head, { band, bleed, channel: 3 })` on a layer's alpha for hair/fur-tip physics via `addMass(rig, mask, { bypassNodes, motion })`. Always bypass rigid/articulated subtrees (`turn.eyewear`, `arm.r`, `arm.l`) so secondary physics only affects soft edges.
   - For 3-joint arms (`shoulder -> elbow -> wrist`), place `shoulder` inside the torso socket, skin distal segments with `{ past }` joint planes (so fingers and held props past the wrist stay 100% rigid), and alternate joint rotation signs (`+shoulder`, `-elbow`, `+wrist`) so the limb unfolds naturally instead of swinging as one stiff piece.
   - **Part & Material Defaults:**

| Class | Examples | Default setup |
|---|---|---|
| `rigid` | eyewear, helmets, mugs, shoes | `rigid: true`, `bypassNodes` in `addMass`, no soft warp; forehead accessories sit behind bushy brows and couple to `brows.y` + `head.pitch` via a 1-segment spring bone |
| `limb` | arms, hands with props | `bypassNodes` in `addMass`, `{ past }` joint planes, alternating `+shoulder` / `-elbow` / `+wrist` |
| `fur` / `hair` | fur tips, hair edges | `perimeterMask({ band: 52, bleed: 28 })` -> `addMass({ motion: { x: 22, y: 16, swell: 12 } })`, `depth` parallax |
| `face` | cheeks, eyes, nose, lips | `0` in `mass`, `blendByMask` for mouth frames, `featherMask({ feather: 10 })` + `maskLayer` for overlaps (`snout`) |
| `atmosphere` / `dangle` | steam, piercings, ribbons | WebGL2 procedural `effect` (e.g. `kind: 'steam'` with Lagrangian trail) for rising vapor; 2–3-segment spring chain (`gravity > 0`) for hanging dangles |
   - **Separating pieces:** separate a part as far as its anatomy and its motion justify: a piece that moves, turns or slides on its own depth gets its own layer, with its hidden area painted.
     - Base references first: isolate each main part (head, body, arms) from the master in its own image chat, so distortion does not build up from one part to the next. Derive the pieces of a part in that part's chat, each from the unchanged base attached again (`codex exec resume <session> "<task>" -i <base>.png`); a piece is never derived from another derived piece. One chat per main base is enough; deeper levels stay in their part's chat.
     - Merge each generated piece with its parent (`mergeVisible`): the pixels the parent shows of it stay, only the hidden area comes from the generation. A piece the parent shows whole in one flat colour (a disc, a rim, a needle) is cut from the parent instead (`solidRegion`). Edits of one canvas usually come back in place: keep a registration only when it gains at least 2 points of colour match and stays within a few pixels; a mostly hidden piece of one colour registers onto the wrong place.
     - Check each piece against its parent at full size before building: outlines that grew (a head shell with bumps where the ears were), strips that merged (a forearm drawn as one with the upper arm) or a piece painted far under its occluder are regenerated in the same chat with the error named.
     - Character types: a cutout of stiff pieces (paper, felt, card, wood) uses `bipedRig({ rigid: true })`: every head depth slides as a whole (ears and other pieces behind the head the other way), the body slides without bending, the neck stays on the body, arms are pieces on their bones with round pins over the joints (`arm.<side>.upper` / `.fore` / `.hand` / `.elbow` / `.shoulder`), and no layer gets inner parallax (trait `style-paper-cutout`). Soft characters (plush, clay, fur) keep warps, soft-tissue mass and depth parallax; drawn and photoreal people keep warps for skin and hair and stiff pieces only for rigid parts (eyewear, props).
     - Appendages on a root (an antenna, a feather, a sprout) get their own layer behind the piece that covers the root, a bone at the root and a spring chain (`head.antenna`); a pointer on the body (a dial needle) gets its own bone (`dial.needle` with optional speech and breath motion). A chain's angle is opposite to a bone's: a bone driven by a chain takes it with the opposite sign, so the piece trails behind a movement.
     - A cast shadow belongs to the piece that casts it and moves with it, drawn on the layer below only where it never moves. Depth of field: the engine has no blur, and a flat cutout needs none; a soft far piece of a photoreal character is blurred in its own image.
3. **Character Breakdown (before generating layers):**
   - Identify the anatomy archetype & occlusion plan (humanoid vs ball-body creature without a neck: keep legs + lower fur core in `torso` trimmed inside `head`'s silhouette, full furry body-head in `head`, `behind: true` on shoulder stubs, and `arm.r.front` / `arm.l.front` for hands/forearms/held props that pass in front of the face).
   - List character-specific extra layers beyond `bipedRig`: piercings/dangles on physics, `eyewear.far` behind `head` with root overlap for wrap-around straps/temples, `eyewear.lens` + moving `eyewear.shine`, held props, and atmospheric effects (steam is the engine `effect` `kind: 'steam'` on a placeholder layer, not wisps on physics chains; list the kinds and their parameter bounds with `robla avatar-catalog --kind effect`).
   - Classify rigid vs soft parts: paint rigid objects (eyewear, helmets, props, hands, shoes) black in `mass.png`, gate `addMass` with `rigidGate`, bypass `mass` for rigid eyewear (`turn.eyewear` via `neck.rigid`), and set `anchors.eyewear.rigid: true` for solid frames/goggles. A part standing on the head above its circle (an antenna, a hat's peak) needs `anchors.head.crown: [x, y]`, the point where it meets the head, or it stays behind when the head turns.
   - Eyes blink as lids mask them: `bipedRig` closes an invisible opening (the whites' shape) to `anchors.eyes.shut`, and the whites, pupils and glints keep their size and show through it. Put `shut` where the character's eyes close (the middle of round eyes, through the pupils' centres), and draw the closed lids (`eye.lids`) closed on that line.
   - Define facial couplings (e.g. `eyes.gazeLift` for heavy-lidded characters so looking up lifts upper eyelids) and character-specific arm gesture kinematics (`raiseAngle`, `raiseY`, `waveAngle`, `forearmWaveAngle`, `waveY` so raised hands pump outward and held props stay level).
   - Choose secondary dynamics: `contrast` vs `depth` inner parallax (`parallax: { id, source: 'depth', map }`), and generate a grayscale soft-tissue mobility map (`mass.png` + `addMass`) when soft fur/cheeks should wobble.
   - Keep `mouth.open` smoothed in `avatar.js` (so speech passes through `slight` on every word) + subtle `jawLift` warp; never alpha-crossfade mouth frames.
4. **Master framing (only the bottom edge may cut the figure):**
   - A tour stage sinks the character's bottom into the frame edge and leaves open space at its sides and above it, so any part cut by the left, right or top canvas edge shows as a hard straight edge on the page.
   - Ask the image model for the whole silhouette inside the canvas: hair, ears, both shoulders, upper arms and sleeves, with flat background beyond them on the left, right and top (at least ~6% of the canvas width at each side, and room above the hair for head lifts and tilts). Never prompt "shoulders reach the image edges" or a side crop; a bust is cut only by the bottom edge.
   - Reject a candidate before any cutting: after background removal, the first and last columns and the top rows must be fully transparent. Every edit and variant keeps that framing. Do not rescue a cut candidate by shrinking or extending it; generate a new one.
5. **Mouth frame images (`slight`, `a`, `ee`, `oh`):** speech switches between them several times a second (`ee` on e/i/y vowels, `oh` on o/u), so any difference between frames beyond the mouth shows as flicker.
   - Change only the lips, teeth and mouth opening. Skin, stubble, beard, moustache, cheeks and chin stay pixel-identical to `default`. Image models redraw hair and skin texture across the whole edited area and often sharpen it or shift its tone; a frame composited through a wide band then makes the beard around the mouth swap texture on every switch. Composite only where the mouth itself changed: a lip-sized region (`diffMask` with a threshold above the redraw noise), grown and feathered by a few px. Check the difference image: outside the lips it must be zero.
   - Keep the shapes conversational and graded: `default` (closed) < `slight` (a lip gap) < `ee` and `oh` (each an opening between `slight` and `a`) < `a` (the widest natural opening). `ee`: lips a little wider with the corners slightly back and a small gap, at most the edge of the upper teeth; never a smile with rows of teeth (the `mouth.corner` warp adds width on top). `oh`: lips slightly rounded around a small oval, with the same lip volume; never a pout or a kiss.
   - One mouth throughout: the same lip color, volume and texture, and the same teeth (shape, shade, position) in every frame that shows them. Reject an edit that changes them; take the teeth for `ee` from `a` when needed.
   - The chin is not part of a frame. A lower lip that drops on a still chin squashes the beard or skin between them, so draw the opening mostly within the lips and let `jawLift` move the chin and lower lip together; set it so the chin visibly follows `a`.
   - Review the composited frames, not the raw edits: a 100% crop of the five mouths side by side, and a loop that flips through them at speech speed, looking for texture that boils, teeth that jump and lip color that shifts. Then play a real recorded line at 1x in WebGL.
6. **Layer roles & coordinates:** Required roles for `bipedRig` are `torso` (neck/pelvis included), `arm.r`, `arm.l` (`r` is the character's right = left side of the screen), `head` (`default`, `slight`, `a`), `head.ee`, `head.oh`, `eye.whites`, `eye.irises`, `eye.lids`, and `brow.r` + `brow.l` when the master shows brows. Optional roles: `eye.rim`, `eye.glints`, `eyewear` / `eyewear.far` / `eyewear.lens` / `eyewear.shine`, `snout`, `tail`, `dial.needle` (a gauge's needle with its hub, over a torso that shows the dial without it), `torso.front` (a part of the body in front of the near arms and behind the head, such as a scarf or collar that covers the shoulder ends of arms pressed on in front of the body).
7. **Photoreal humans** are the exception to separate layers: one master on a white studio background and same-image edits of it, matted, cut and composited by code (`avatars/tools/bust.mjs`) and rigged with `bustRig` (`avatars/tools/bust-rig.mjs`), or, when the character needs hands, gaze or hair apart from the head, cut into a layered human (`avatars/tools/human-cut.mjs`, `humanRig` in `avatars/tools/human-rig.mjs`). Follow [photoreal-human.md](photoreal-human.md) (catalog `preset/human-photoreal-bust`) instead of the next step.
8. Use a normalized transparent-alpha master portrait as the coordinate and color reference. Generate each layer on the same canvas with real alpha (no white background), clean faint alpha noise (`<= 20 -> 0`, `>= 240 -> 255`; faint alpha 1..20 is the generator's baseline and needs no regeneration or waiver, only one look at the assembled rig, but a rig layer with faint specks over it, small islands of alpha over 20, or noise visible in the rig is the gate finding `layer.alpha-noise`: clean them or regenerate), defringe arm/limb edges, and register each layer against the master with `avatars/tools/register.mjs` (and `avatars/tools/palette-sheet.mjs` if mouth frames drift in tone). Note that `register.mjs` outputs `scale = parentPixelsPerLayerPixel`, whereas `packAvatar`'s `placement.scale` expects `1 / scale`. Separate eyeball sclera (`eye.whites`, also the shape of the lids' opening) from heavy/fleshy eyelids (`eye.rim`, drawn above irises), keep `brows` free of eyelid skin, and keep full round irises behind heavy lids so downward gaze never shows a flat top cut. For ball-body characters, trim `torso` inside `head`'s silhouette so head turns/rolls do not expose a doubled fur outline.
   - The rig follows the master. Every part, its look and its stacking come from it: pass `master` to `bipedRig` so it measures whether the arms are behind or in front of the torso (an explicit `behind` that contradicts the master throws), and leave out a part the master does not show (for example brows) and list it in the avatar's `absent`. A base or feature layer that barely matches the master is the gate finding `registration.not-on-master`. Score each layer by what its parent shows: a part the parent shows is compared like for like (base and feature layers keep the 0.5 colour floor and their landmark limits); a layer that is mostly painted where the parent shows something else, such as an eye white whose parent shows the iris, is scored only on its comparable pixels (`passportFor(..., { comparable })`, for an eye white the sclera visible beside the iris, without iris, pupil and occlusions), and when those are under a quarter of it or 200 px the passport asks for a person (`registration.visual-review`) instead of passing; a state the master does not show (lids half or fully closed, other mouth shapes) is an `alternate` layer, not scored against the parent, and is checked by eye for its surrounding skin, brightness, contour, identity and continuity with the neighbouring states. Keep the registration search near the placement a layer is built at (`window`), so a mostly painted layer is not pulled off its part.
9. Pack with `packAvatar` / `writeAvatar` (requires `ffmpeg` in `PATH` for `.webp` atlases) or `robla avatar-pack` before producing the remaining expressions. Capture catalog/loading stills (`stand.webp`, `portrait.jpg`, `face.jpg`) from the **real live WebGL idle render** (never from raw `master.png`) so the preview matches the live avatar with zero visual jump. In the real WebGL renderer, visually compare `rest` with the master, blink, gaze directions, brows, all mouth shapes (`slight`, `a`, `ee`, `oh`), head turns/tilts, arm raises, and combined poses. Fix gaps, doubled outlines, and sliding color boundaries at their source.
10. Run `robla avatar-check <avatar.json>` and verify the finished character through the same inputs as a tour (`setState`, `onCue`, `setSpeechClock`). When adding a new guide + voice to a multi-guide tour, synthesize all turns in one take (`google/gemini-2.5-pro-tts`) and align with `robla align` so timbre stays consistent across turns.

**Production workspace and catalog:** `robla avatar-workspace <characterDir> [--preset <id>]` writes `avatar.workspace.json` next to the sources: a passport per master, candidate and layer (sha256, size, alpha, framing, parent and colour match on it), the selected variant of each slot, snapshots, stage status, waivers and lessons. A layer made from a master that was replaced is reported stale. `robla avatar-catalog` lists the versioned traits, presets, effects, checks (with hard / gate / advisory severity) and recipes; a project pins the versions it uses, and a lesson from production becomes a proposal in `catalog/proposals/`, never a silent change of a default. The same commands are in `robla/production` (`createProductionCommands`) for the editor and agents. Stages are guidance, not a sequence: only a stale or rejected parent blocks work on its children. `robla avatar-editor <characterDir>... [--port <n>]` opens a local editor with a tab per folder: a layer tree (the packed rig's layers with visibility toggles, each slot's variants over time with a pick action), a viewport (a variant on its parent layer with onion and A/B flip, the rig assembled at rest or live), passports, findings, stages with their catalog items, and snapshots. It is also the folder's single writer: a person uses a variant, takes and pins snapshots, waives findings and confirms waivers there, and the same allowlisted commands are WebMCP tools (`robla_<command>`) for an agent in the page. A sidebar chooses a workspace (a default layout of panels and view for a kind of work; changes are kept per character folder and workspace until reset, and the character tab stays), and `robla_ui_*` tools let an agent use the interface itself: read its state (`robla_ui_state`), choose a workspace or tab, resize, open, close or full-screen panels, set the interface and viewport scale, inspect elements and their state, act on them (as the agent: a person-only action stays refused), and take PNG screenshots (`robla_ui_capture`: the viewport canvas at its own resolution without permission; the page, a panel, an element or a region once a person allows tab capture in Settings). An agent's waiver stays proposed until a person confirms it, a second editor on the folder is read-only, and a write based on a file that changed on disk is refused. Its live mode has an inspector that tunes the packed avatar (`out/avatar.json`) within the engine's bounds (physics chains, parallax gain, runtime effect parameters, moods), checks each change with `overrides.check`, exports `overrides.json` and saves it to `out/overrides.json`. The same inspector is public as `<robla-avatar-inspector>` (`robla/components/robla-avatar-inspector`, with the optional `symbiote-ui` peer), so a site can offer the configuration of a finished avatar without any production code. The Perform workspace plays the live avatar's emotions and phrases (the character's own `voice/index.json` lines, else the base phrases: recorded and aligned tour lines, so checking speech costs no new voice) through the tour runtime, and its base level and issues panel shows each criterion of the base standard as met, missing or to review, each required mouth and emotion as present or missing, and every open issue: recorded issues, base-standard gaps, blocking findings, next actions, proposed waivers and the one look at the assembled rig that baseline noise asks for. It also plays the avatar's own gestures.

**Driving the avatar editor as an external agent:** the editor is the agent's harness. It holds the character folder's state, says which stage to work on and what is still open, and runs the same commands for an agent and for the person in the page. The agent works without asking for each action; a person's decisions stay theirs.

- Start or find the editor:
  - Install `robla@0.5.1` or later from npm for `avatar-editor`. Run `npx robla --help` to check the commands. From a source checkout, run `npm ci` and use `node <robla>/bin/robla.js` wherever this section says `robla`.
  - `robla avatar-editor <characterDir>... [--port <n>]` serves one or more folders on 127.0.0.1, preferring port 47817 (or `--port`, or `ROBLA_EDITOR_PORT`) and taking a free port when that one is busy. For folders an editor already serves, it reports that editor and starts nothing.
  - `--team-memory <dir>` (or `ROBLA_TEAM_MEMORY`) names a local folder holding Team Memory documents under their paths, so the guide serves the skill text they cite; `--team-memory-entry <url>` (or `ROBLA_TEAM_MEMORY_ENTRY`) names the entry point an agent reads them from otherwise. The editor holds no credentials for the team's document store.
  - `robla avatar-editors [--json]` lists the running editors (URL, pid, folders). The desktop app (`desktop/`) runs the same editor in its own window.
- Connect:
  - stdio: `robla avatar-editor-mcp [characterDir...]` (for example `claude mcp add robla-editor -- robla avatar-editor-mcp`, or from a checkout `claude mcp add robla-editor -- node <robla>/bin/robla.js avatar-editor-mcp`). Other clients take the same command: `codex mcp add robla-editor -- robla avatar-editor-mcp` (Codex, `[mcp_servers.robla-editor]` in `~/.codex/config.toml`) and `opencode mcp add robla-editor -- robla avatar-editor-mcp` (OpenCode, a `local` server under `mcp.servers` in the project's `opencode.json`; `--global` for every project). A token set with `ROBLA_EDITOR_TOKEN` instead of the stored one is passed to the bridge with the client's `--env`. The bridge finds the editor and its token on every request, follows it to a new port after a restart, sends `tools/list_changed` when an editor starts or stops and passes on the editor's change notifications (it subscribes again after a restart). Name the folders when several editors run; without them it takes the newest.
  - HTTP: POST to `<editor URL>/mcp` with `Authorization: Bearer <token>`; `robla avatar-editor-token` prints the token (`ROBLA_EDITOR_TOKEN` overrides it). Loopback only; a request from another browser origin is refused. A GET on the same URL with the token, the `mcp-session-id` and `accept: text/event-stream` opens the session's event stream.
- First call: `robla_guide` (optional `workspace`, and `stage` to read another stage). It returns:
  - `revision`, the base of this session's next writes, and `changesSinceYourRead` (who wrote what since this session last read, when someone did); `stage` (the first one not PASSED, or the one asked for) and `stages`, each with its status, note and tools; `tools.stage` and `tools.any` (tools for every stage).
  - `baseLevelMet`; `next`: the agent's actions from the open issues (recorded issues, base-standard gaps, blocking findings, the workflow), each with `tool` when a tool settles it, at most 10 (`nextTotal` counts them all); `waiting`: what only a person (`decision.grant`) or the owner (the S7 verdict, the review look) settles, never yours to do; `resolvedIssues`, a count.
  - `catalog`: the stage's items with their `knowledge` references, and `skills`: each cited section once, with `text` (from robla's files, or from the local Team Memory copy), or `text: null` and `read`: read that Team Memory document (by its path) and section yourself through your own access, and say so when you cannot.
  - `resume` (where the folder stands after a reopen), `handoffs` (open handoffs waiting for an agent) and `rules`.
- Resources and prompt: the guide is `robla://guide/<workspace>` and per stage `robla://guide/<workspace>/<S1..S8>` (template `robla://guide/{workspace}/{stage}`); reading one sets the revision like the tool. This skill is `robla://skill/robla`; the prompt `robla_stage_brief` briefs a stage with its next actions and skill text.
- Changes: when a person or another agent writes, every other session with an open event stream gets `notifications/message` (`data.event` `workspace.changed`, with `workspace`, `revision`, `by` and `command`), and a session subscribed (`resources/subscribe`) to a guide resource of that workspace gets `notifications/resources/updated`. Read the guide again before building on the old state. Some clients (Claude Code among them) receive these notifications without showing them to the model: the next guide's `changesSinceYourRead`, or a refused write, tells the agent then.
- Stages are guidance, not a sequence: S1 Concept and master, S2 Reference tree and layer plan, S3 Layers (generate, cut, register, merge), S4 Rig, physics, parallax and effects, S5 Tool acceptance, S6 Engine behaviour, S7 Owner approval, S8 Tour integration and publish. Statuses: NOT_STARTED, IN_PROGRESS, PASSED, FAILED, BLOCKED, AWAITING_OWNER.
- Tools (the guide and the command tools take an optional `workspace`, the character folder's workspace id; the interface tools below do not):
  - State: `robla_workspace_get`, `robla_stage_suggest`, `robla_stage_set`, `robla_catalog_search`, `robla_catalog_get`.
  - Sources: `robla_source_import` (copy a master, candidates, layers or recorded voice into the folder from uploads or a local path; the source is only read, and a different file of the same name is refused), `robla_workspace_inventory` (build or refresh the passports; first in a new folder), `robla_variant_select`, `robla_variant_judge` (accepted or rejected, with a note on what was looked at, or candidate to take a judgement back; recorded as the agent's judgement).
  - Snapshots: `robla_snapshot_take`, `robla_snapshot_pin`, `robla_snapshot_restore`, `robla_snapshot_compare`.
  - Findings and waivers: `robla_check_run` (the packed avatar), `robla_decision_waive` (with the finding's message; stays proposed until a person confirms or declines it).
  - Quality and handoffs: `robla_quality_review` (each variant's acceptance apart from its outstanding checks, with severity, waiver state, layer and frame; a scene's findings with the part and composition), `robla_quality_mask` (a check's problem pixels, before and after), `robla_handoff_list` and `robla_handoff_frame` (findings handed off from the canvas, with revision, target, coordinates, time, pose and the captured frame), `robla_handoff_create`, `robla_handoff_respond` (what was done; a person accepts or reopens it).
  - Tuning: `robla_effect_list`, `robla_effect_describe`, `robla_overrides_check`, `robla_overrides_get` (the overrides and their revision), `robla_overrides_save` (with `base`, the revision read; a save on an older one is refused and kept as a draft).
  - History (character and scene folders): `robla_history_list` (`resume`: last checkpoint, stage, changes since and open drafts; each write with who made it and the paths it changed), `robla_history_checkpoint`, `robla_history_undo` (one change, leaving later changes by others in place; an agent undoes only an agent's change), `robla_history_recover` and `robla_history_dismiss` (settle a refused draft).
  - Tours: `robla_tour_link`, `robla_tour_unlink`, `robla_tour_check`.
  - Base level and issues: `robla_base_report` (each required mouth, base emotion, blink and breath present or missing, the mouth mechanics criteria met, missing or to review, `standard` with every criterion of the base standard and its status, and the custom moods and gestures as extensions; it needs `out/avatar.json`), `robla_issues_list` (recorded issues, base-standard gaps, mouth criteria left to a person's review, blocking findings, next actions, decisions a person must take and the review look, each with the action that settles it and `who`: agent, person or owner; `resolved: true` adds the resolved recorded issues with their resolution), `robla_issue_add` and `robla_issue_resolve` (with a note on what was done and how it was checked), `robla_phrases_list` (the lines to check speech with).
  - Interface, in the open editor page (a browser tab, the desktop app or a headless browser the agent starts; without a page they answer that none is open; they act on the character tab in front, which `robla_ui_tab_select` changes, and the `workspace` of `robla_ui_workspace_select` is an editor workspace from `robla_ui_state`, a layout such as Review, not a character folder): `robla_ui_state`, `robla_ui_workspace_select`, `robla_ui_tab_select`, `robla_ui_layout_set`, `robla_ui_scale_set`, `robla_ui_inspect`, `robla_ui_interact`, `robla_ui_capture` (target `viewport` needs no permission; page, panel, element and region captures need a person to allow tab capture in Settings, the desktop app needs no consent), and the live avatar's performance: `robla_ui_avatar_mood`, `robla_ui_avatar_gesture`, `robla_ui_avatar_speak`.
- Rules:
  - One editor writes a folder; a second editor on it is read-only.
  - Every write is based on the revision this session last read (`robla_guide`, a guide resource or `robla_workspace_get`); after someone else's change it is refused: read again and redo it on the new state.
  - `decision.grant`, `decision.decline` and `handoff.decide` are never agent tools: an agent's waivers stay proposed, the one who proposed or responded never also decides, and the agent sets S7 to AWAITING_OWNER, never PASSED or FAILED.
  - Who acted is the label each request carries on this machine (the page, or MCP for agents), not a verified identity: any local process can claim to be the page.
  - Before asking for review, `robla_base_report` has no criterion of `standard` missing and every open issue is settled or stated.
  - Stop only the processes you started, by pid; never by name or pattern.

**Tuning a finished avatar:** never edit a packed `avatar.json` by hand to tune motion or expressions. Tune with an overrides file (`robla-avatar-overrides` v1, next to the avatar.json): it names `avatarId` and `avatarSha256` and holds only changed values, each within its declared bounds (`describeOverrides` lists them). Moods and the greeting gesture are avatar data (`moods`, `gestures` in avatar.json, over the engine's `AVATAR_MOODS` and `AVATAR_GESTURES`), so a character can have its own faces and states. Re-packing changes the hash and refuses old overrides: tune again on the new avatar. Run `robla avatar-overrides <avatar.json> [overrides.json]` before shipping; it refuses out-of-bounds values and hash mismatches and reports findings the overrides add (for example `mood.flat`).

**Proven shipped examples:** [`docs/avatars-example.md`](../../docs/avatars-example.md) walks through two characters built this way (`dino`, `rocker`) — their buildscripts, shipped atlases, `avatar-check` results, and the caveat that generated layer sources live outside Git.

## Scene authoring and editor compatibility

Before delivering a scene, open its actual folder with `robla avatar-editor --scene <folder>` using the engine revision intended for playback. Check both compositions, scrub the timeline and inspect the actor, plate and sound controls. Save a working copy, reopen it and compare its keys and track settings. Verify the same scene through the host page with live parameter changes.

When adding a scene property, update the shared schema, runtime, editor controls and timeline where applicable, documentation and a round-trip regression check together. Validate the host’s source and generated scenes with the editor’s engine. A separately bundled player can accept fields missing from the editor. Resolve version drift before release, preserving the authored keys.
