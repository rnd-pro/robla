---
name: robla
description: >
  Author, validate, align, compile, and rhythm-check ShowMD v1 guided tours
  with robla. Covers ShowMD v1 scene syntax, directory catalogs, non-blocking
  speechWait choreography, deictic media cues, authored-vs-TTS separation,
  OpenRouter word-level ASR alignment, format-neutral content-addressed audio
  manifests (.mp3 and .opus), static rhythm checks, and host player integration
  (BCP-47 locale matching, playbackRate synchronization, and shared-page
  routing). Use when building narrated web walkthroughs, interactive product
  demos, or ShowMD audio pipelines.
license: MIT
metadata:
  author: rnd-pro
  version: "1.0"
---

# robla — Guided Tour Authoring Skill

`robla` is a standalone, framework-independent toolchain that compiles **ShowMD v1**
Markdown scenes into executable guided tours — from zero-audio (`text`) and browser
TTS (`tts`) walkthroughs to word-aligned recorded audio (`audio`). It runs on Node.js
20+ with zero runtime dependencies in pure ESM JavaScript + JSDoc.

**Ownership boundary:** `robla` owns Markdown scene parsing, catalog discovery,
zero-audio/TTS timing estimation, OpenRouter ASR word alignment, content-addressed
audio manifests, WebVTT/SRT caption export, static validation,
`workspace-presentation-authoring-project-v2` compilation, and static rhythm reporting.
External audio recording/TTS synthesis and host DOM rendering stay outside build-time
compilation.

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
| `persona` | no | The scene's performer (for example `host` or `robot`); gesture overlaps are checked per performer, and the player can give each performer its own turns |
| `mood` | no | The performer's emotion during the scene (`happy`, `hint`, `wrong`, `listening`); an avatar shows it on its face and hands |
| `title`, `period`, `projectId` | no | Card metadata consumed by host UI |
| `actionLabel` | if `details.show.md` exists | Button label to open the optional detail branch |
| `act` | no | Dialogue act tag (`explain` by default); must be valid in the target workspace compiler |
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
| `robla/player/recording` (browser) | `createNarratedTour` (`avatarAdapter` for an external avatar; `robotPerforms` and `together` for a duet, where the speaker draws on top, the waiting robot flies back to its rest point and `marks: 'turn'` fades earlier turns' marks; a recording with `live` is spoken by the browser voice), `recordNarratedTour`, `createAvatarBridge` |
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
   - Also validate frontmatter `act:` (`dialogueAct`) against the downstream
     workspace compiler before compilation.
2. **Rhythm audit (`analyzeTourRhythm`)**:
   - Reports `short`, `void`, `sparse`, `pauses`, `mid-phrase`, `weak-anchor`,
     `backtrack`, `off-topic`, `monotony`, and `repeat-target` (including nested
     same-zone targets such as `section.row.value` followed by `section.row`,
     plus optional host `resolveZone` grouping).
   - Resolve all `[important]` findings before accepting a tour.

## Host Player Integration Contract

When wiring compiled `robla` output into a browser player:

- **Narrated video:** record with `robla/player/recording` from a finished,
  word-aligned narration (see `examples/narrated-tour`). Never dub a silent
  screen recording: mouth, captions and gesture sounds follow only audio the
  player is playing. Pass `onClick` when a `@do click` cue must activate the
  control.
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

1. Choose the behaviors the character will perform. Map each one to the engine input, the rig parameter and the artwork that moves. For example, a spoken greeting raises `arm.r`, while mood-driven arm movement uses `arm.r.wave`. Declare and bind the channels needed for the chosen performance.
2. Use the approved neutral portrait as the coordinate and color reference. For each moving joint, identify who owns the visible outline, which part continues underneath and where its pivot sits. Preserve the master's visible pixels, repaint the hidden area and register the parts against the master. Split independent limbs by connected alpha components. Keep speech expressions local to the jaw or mouth when the rest of the head should stay fixed.
3. Pack a small rig containing the torso, head and both arms before producing the remaining expressions. In the real renderer, compare rest with the master, turn and tilt the head, raise each arm and combine a head turn with a raised arm. Inspect the shoulders and neck in motion on light and dark backgrounds. Fix gaps, doubled outlines and sliding color boundaries at their source. Use overlapping art and blend mesh weights across a continuous painted surface where a rigid pivot exposes the cut.
4. Verify the finished character through the same inputs as a tour. Exercise its supported emotions with `setState`, a target with `onCue` and speech with `setSpeechClock`, including a greeting if supported. Watch the transition back to idle. Direct `setParameter` controls are useful for diagnosing an individual joint. Record which behaviors were observed through the tour inputs.
