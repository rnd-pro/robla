[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org) [![ESM](https://img.shields.io/badge/ESM-only-F7DF1E?logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules) [![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)

# robla

**`robla` compiles ShowMD v1 Markdown scenes into executable guided tours — from zero-audio walkthroughs and browser TTS to word-aligned studio voiceover.**

Author guided product walkthroughs and narrated documentation tours in plain Markdown files. `robla` is a standalone, framework-independent toolchain that parses inline visual cues, validates targets and timing budgets, runs static rhythm checks, optionally aligns spoken words to finished recordings via OpenRouter ASR, builds content-addressed audio manifests, exports WebVTT/SRT captions, and compiles presentation graphs. Zero runtime dependencies, pure ESM JavaScript with JSDoc, Node.js 20+.

> **Try it right now:** run `npx robla init ./my-tour` (creates a single-file zero-audio tour) or inspect [`examples/zero-audio-tour`](./examples/zero-audio-tour/scenes/en/010-quickstart/main.show.md) and [`examples/minimal-tour`](./examples/minimal-tour).

## Three Narration Modes

Start with one plain Markdown file and upgrade to voiceover whenever you need it:

- **`narration: text` (default when no `@audio` is present)** — zero-audio / reading-cadence walkthroughs with estimated word timings. No recordings, manifests, or API keys required.
- **`narration: tts`** — browser `speechSynthesis` or runtime TTS narration without pre-recorded clips.
- **`narration: audio`** — finished `.mp3` or `.opus` recordings with OpenRouter ASR word alignment (`workspace-aligned-sequence-v3`) and SHA-256 `manifest.json` verification.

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

- **`robla` owns:** ShowMD v1 grammar, directory catalog discovery, zero-audio/TTS timing estimation, OpenRouter ASR word alignment, SHA-256 audio manifests (`.mp3` and `.opus`), WebVTT/SRT caption export, static validation, static rhythm audits, and presentation project compilation.
- **External to `robla`:** Audio recording / external TTS synthesis and host DOM rendering.

## 30-Second Quick Start

Install from GitHub (or run from a local clone):

```sh
npm install github:rnd-pro/robla
```

Scaffold a self-contained starter catalog and run the full offline pipeline:

```sh
npx robla init ./my-tour
npx robla check ./my-tour/scenes
npx robla rhythm ./my-tour/scenes --strict
npx robla compile ./my-tour/scenes --out ./my-tour/project.json
```

Or try the bundled 2-scene example (with a `details.show.md` branch) directly in this repository:

```sh
node ./examples/minimal-tour/run.mjs
```

## ShowMD v1 at a Glance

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
- **Any BCP-47 language** (`en-US`, `ru-RU`, `de-DE`, `es-ES`, `ja-JP`, ...) is accepted by default unless the host passes a `supportedLocales` allowlist.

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

## Browser Player

`robla/player` plays a compiled project in the browser with no dependencies. By default every turn is timed with the same estimate the compiler uses, so the cue order matches `check`. For recorded narration, pass `timings` (word times from each aligned sequence, via `timingFromAlignedSequence`) and a `createMediaClock` with one clip URL per turn: the tour then follows the real audio clock. For browser TTS, pass `createSpeechClock({ timeline: buildTimeline(project) })` as `clock`: it speaks each turn with `speechSynthesis` and uses word `boundary` events for timing. Limits: seeking restarts the turn it lands in, and the rate applies from the next turn.

```js
import { createTourPlayer, createDomPresenter, mountTourPanel } from 'robla/player';

const project = await (await fetch('/tour/compiled.json')).json();
const player = createTourPlayer({ project, presenter: createDomPresenter(), onEvent: (type, detail) => {} });
mountTourPanel(player);
```

Stage 1 draws focus frames and scrolls. Other cues (navigate, click, select) are delivered to `onEvent` for the host to handle. Regenerate the demo project with `robla compile examples/zero-audio-tour/scenes > examples/zero-audio-tour/compiled.json`.

## Lessons and Voice

`robla/lesson` runs interactive lessons: `parseShowMd` / `parseCourseGraph` read the lesson format (course graph, pages, narration modes), `resolveSemanticTarget` finds page targets, `createStrokeEngine` draws strokes, and `createShowMdRuntime` plays a lesson with the presenter cursor from `robla/player/visual`. `robla/voice` holds speech and voice input: `createSpeechEngine` (browser TTS with word timing and aligned audio), `prepareSpeech`, `createVoiceListener`, `matchVoiceIntent` and `matchAnswer`. `robla/lesson` re-exports `robla/voice`.

## Avatars

`robla/avatar` holds the show's avatar: the round robot presenter (the runtime's default, with the pointer from `robla/player/visual`). `robotPortraitMarkup()` draws its head for a chooser; `mouthOpenForClock`, `mouthFormForState` and `mouthTongueForClock` turn the speech clock's word times into mouth movement for any avatar.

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
