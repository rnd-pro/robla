[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org) [![ESM](https://img.shields.io/badge/ESM-only-F7DF1E?logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules)

# robla

**`robla` compiles ShowMD v1 Markdown scenes into executable guided tours with word-aligned voiceover.**

Author guided product walkthroughs and narrated documentation tours in plain Markdown files. `robla` parses inline visual cues, checks targets and audio hashes, aligns spoken words to finished recordings through OpenRouter ASR, builds content-addressed audio manifests, and prints static rhythm reports. The package has zero runtime dependencies and runs on Node.js 20+.

> **Learn more**: [ShowMD v1 Format Specification](./docs/showmd-v1.md)

## Why robla?

- **Markdown as the single source** — narration text, visual intents, and scene order live in `<locale>/<NNN-id>/main.show.md` folders; compiled presentation graphs and duration schedules are generated build artifacts.
- **Word-anchored cues** — attach `@go`, `@show`, `@mark`, `@select`, `@do`, or `@media` directly to the spoken word they belong to, and derive millisecond timings from observed word alignment.
- **Non-blocking voiceover flow** — `speechWait: explicit` runs visual highlights alongside narration by default and pauses speech only on setup transitions or explicit `wait:yes` cues.
- **Format-neutral audio manifests** — package `.mp3` or `.opus` recordings with SHA-256 verification and `workspace-aligned-sequence-v3` word timings for any scene count and TTS source.
- **Static rhythm checks** — catch cramped cues, long visual gaps, mid-phrase pauses, backtracking jumps, and off-topic anchors at `file:line` precision before opening a browser.

## What is ShowMD v1?

ShowMD v1 is a scene grammar that places HTML comment directives inside plain narration text:

```markdown
---
id: overview
lang: en-US
showmd: v1
speechWait: explicit
title: Overview
chat: Starting the guided tour.
---

## [overview | mode=read] Overview
@audio ../../../audio/voice/<revision>/clips/01-overview-<sha>.mp3
@align ../../../audio/voice/<revision>/aligned/01-overview.json

<!-- @go profile/photo -->Welcome to the workspace.
<!-- @show media/workspace/image/architecture -->Here you can see how the runtime layers connect.
```

The comment before the first word runs as scene setup. Every comment inside the prose binds to the next spoken word or wrapped `@select` phrase and is stripped from narration before speech hashing and alignment.

## Key Features

### Parsing and Catalog Discovery

- `parseShowMdV1` and `readShowMdFrontmatter` parse scene headers, audio/alignment links, spoken words, and cue options with exact line numbers.
- `readShowCatalog` discovers `<locale>/<NNN-id>/main.show.md` and optional `details.show.md` branches, enforces unique ordering, and skips `_`-prefixed folders or `draft: true` scenes.

### Alignment and Web Audio Manifests

- `alignClipWithOpenRouter` transcribes finished recordings with word-level timestamps through OpenRouter (`/api/v1/audio/transcriptions`, defaulting to `elevenlabs/scribe-v2`).
- `buildAlignedSequence` normalizes timestamps into canonical `workspace-aligned-sequence-v3` JSON with RFC 8785 integrity hashes.
- `buildAudioManifest` and `validateAudioManifest` generate deterministic `manifest.json` files and release selectors for `.mp3` and `.opus` clips.

### Validation, Compilation, and Rhythm Analysis

- `checkShowMdScene` validates syntax, pluggable host target registries, cross-page `@go` transitions, `speechSha256` match, minimum alignment share, and gesture windows.
- `compileShowCatalog` emits `workspace-presentation-authoring-project-v2` payloads ready for `symbiote-workspace` and `symbiote-ui` runtimes.
- `analyzeTourRhythm` and `formatRhythmReport` flag `short`, `void`, `sparse`, `pauses`, `mid-phrase`, `weak-anchor`, `backtrack`, `off-topic`, `monotony`, and `repeat-target` findings.

## Quick Start

```sh
npm install github:rnd-pro/robla
```

```js
import { compileShowCatalog, analyzeTourRhythm, formatRhythmReport } from 'robla';

let compiled = compileShowCatalog({
  root: './scenes',
  locale: 'ru',
  show: { id: 'portfolio-tour', title: 'Portfolio Tour' },
});

if (compiled.errors.length) {
  throw new Error(compiled.errors.map((e) => `${e.file}:${e.line}: ${e.message}`).join('\n'));
}

let rhythm = analyzeTourRhythm({ root: './scenes', locale: 'ru' });
process.stdout.write(formatRhythmReport(rhythm));
```

## CLI

```sh
npx robla inspect ./scenes
npx robla check ./scenes
npx robla rhythm ./scenes --locale ru
OPENROUTER_API_KEY=... npx robla align ./clip.mp3 --out ./aligned/01-intro.json --lang ru --speaker main
```

## Agent Skill

`robla` ships a standalone agent skill at [`skills/robla/SKILL.md`](./skills/robla/SKILL.md) covering ShowMD v1 authoring, deictic media cues, authored-vs-TTS separation, OpenRouter ASR alignment, audio manifests, rhythm checks, and host player integration contracts.

```sh
npx skills add rnd-pro/robla
```

## Documentation

- [ShowMD v1 Format](./docs/showmd-v1.md) — directory layout, frontmatter fields, intents, and audio checks.
- [Agent Skill (`skills/robla/SKILL.md`)](./skills/robla/SKILL.md) — authoring, alignment, validation, and player integration rules for coding agents.
- [llms.txt](./llms.txt) — resource map and package boundaries for coding agents.

## License

MIT © [RND-PRO.com](https://rnd-pro.com)

## Related Projects

- [symbiote-ui](https://github.com/rnd-pro/symbiote-ui) — Web Components, presenter cursor, alignment runtime, and WebMCP descriptors.
- [symbiote-workspace](https://github.com/rnd-pro/symbiote-workspace) — presentation authoring schema, timeline projection, and portable workspace configs.
- [symbiote-engine](https://github.com/rnd-pro/symbiote-engine) — composable backend execution graphs and local media providers.
- [jsda-kit](https://github.com/rnd-pro/jsda-kit) — ESM static generation and SSR toolkit.
- [Symbiote.js](https://github.com/symbiotejs/symbiote.js) — standards-first reactive Web Components framework.

Made with ❤️ by the RND-PRO team
