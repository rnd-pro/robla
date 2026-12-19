<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme/robla-logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme/robla-logo.svg">
    <img alt="robla" src="./assets/readme/robla-logo.svg" height="64">
  </picture>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org) [![ESM](https://img.shields.io/badge/ESM-only-F7DF1E?logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules) [![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)

**Write guided tours in Markdown. Place a cue next to the word it belongs to, then play the scene on your website.**

[![Watch the Robla dialog tour with sound on YouTube](./assets/readme/robla-presenter.gif)](https://youtu.be/no6lnpfJ_SY)

[Watch with sound (Host Guide)](https://youtu.be/no6lnpfJ_SY) · [Alternate guide (Dino Guide)](https://youtu.be/pLPgW1tuJn8)

Write narration as prose and place cues beside the words that trigger actions on the page. Robla checks and compiles scenes for the browser player, from plain text or browser TTS to word-aligned audio with a robot presenter or AI-rigged 2D avatars.

## Write the tour in Markdown

The `@show` cue scrolls to and frames the diagram when narration reaches that word:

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

On the page, `data-tour="media/home/diagram"` identifies the target. See [`docs/showmd-v1.md`](./docs/showmd-v1.md) for the full grammar, frontmatter fields, intents, and timing budgets.

## How it works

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
  Compiled presentation project JSON -> browser tour player (robla/player)
```

- **Robla provides:** the ShowMD v1 parser, catalog reader, checker, rhythm analyzer, compiler, browser player, speech timing, audio alignment, caption export, and 2D WebGL2 avatar engine.
- **Your app provides:** the page and its `data-tour` targets.

## Quick start

```sh
npm install github:rnd-pro/robla --allow-git=all
```

Robla depends on symbiote-ui pinned to a Git commit, and npm 12 fetches Git dependencies only when allowed (`--allow-git`, or `allow-git` in the project's `.npmrc`).

Create a starter Markdown scene, check it, and compile it:

```sh
npx robla init ./my-tour
npx robla check ./my-tour/scenes
npx robla rhythm ./my-tour/scenes --strict
npx robla compile ./my-tour/scenes --out ./my-tour/project.json
```

Or run the bundled 2-scene example with a `details.show.md` branch:

```sh
node ./examples/minimal-tour/run.mjs
```

## CLI Reference

| Command | Description |
|---|---|
| `robla init [dir] [--mode text\|tts\|audio] [--locale en] [--id welcome] [--force]` | Scaffold a starter catalog (`text` mode by default) |
| `robla inspect <catalogDir>` | Print JSON summary of locales, scenes, narration modes, and errors |
| `robla check <catalogDir> [--locale <loc>] [--require-audio] [--json]` | Validate catalog layout, ShowMD syntax, targets, manifest hashes, and timing |
| `robla rhythm <catalogDir> [--locale <loc>] [--json] [--strict] [--page <url>]` | Analyze visual cadence and (with `--page`) live scroll behavior in Chrome |
| `robla compile <catalogDir> [--locale <loc>] [--out <file>] [--require-audio]` | Compile catalog scenes into presentation project JSON |
| `robla align <audioFile> --out <file> [--lang en] [--speaker default]` | Transcribe audio via OpenRouter ASR and write `workspace-aligned-sequence-v3` JSON |
| `robla manifest <releaseDir> --voice <id> --locale <loc> [--catalog <scenesDir>]` | Build content-addressed `manifest.json` from `clips/` and `aligned/` |
| `robla export <alignedJsonOrShowMd> [--format vtt\|srt] [--out <file>]` | Export WebVTT (`.vtt`) or SubRip (`.srt`) captions |
| `robla avatar-pack <rig.json> <skinDir> --out <dir> [--scale 1]` | Pack full-canvas layer PNGs onto a rig (`atlas.png` + `avatar.json`) |
| `robla avatar-check <avatar.json> [--json]` | Validate avatar inputs, head turns, state faces, mouth, and physics |
| `robla avatar-overrides <avatar.json> [overrides.json] [--out <merged.json>]` | Check tuning overrides against the avatar hash and bounds; write the merged avatar |
| `robla avatar-workspace <characterDir> [--preset <id>] [--sheets <slot,...>] [--at <iso>]` | Write `avatar.workspace.json`: a passport per master, candidate and layer, stale variants, next actions |
| `robla avatar-catalog [words] [--kind effect] [--stage S4]` | Search the versioned production catalog (traits, presets, effects, checks, recipes) |

## Programmatic API

| Import | Key exports |
|---|---|
| `robla` | All core exports + `canonicalizeJson`, `sha256Hex`, `computePrefixedIntegrity` |
| `robla/parser` | `parseShowMdV1`, `readShowMdFrontmatter`, `SHOWMD_V1_INTENTS`, `SHOWMD_V1_POLICIES` |
| `robla/catalog` | `readShowCatalog`, `listCatalogShowFiles`, `SHOW_MAIN_FILE`, `SHOW_DETAILS_FILE` |
| `robla/align` | `alignClipWithOpenRouter`, `buildAlignedSequence`, `alignNarrationWords`, `estimateNarrationTimings`, `readAlignedWords` |
| `robla/captions` | `buildCaptionCues`, `formatWebVtt`, `formatSrt` |
| `robla/manifest` | `buildAudioManifest`, `validateAudioManifest`, `resolveAudioProfile`, `SUPPORTED_AUDIO_PROFILES` |
| `robla/check` | `checkShowCatalog`, `checkShowMdScene`, `localeFromLang` |
| `robla/compile` | `compileShowCatalog`, `readSceneMedia`, `DEFAULT_COMPILE_TIMING`, `COMPILED_PROJECT_SCHEMA` |
| `robla/rhythm` | `analyzeTourRhythm`, `formatRhythmReport`, `DEFAULT_RHYTHM_RULES` |
| `robla/player` | `createTourPlayer`, `createDomPresenter`, `createMediaClock`, `createSpeechClock`, `buildTimeline` |
| `robla/player/recording` | `createNarratedTour`, `loadRecordings`, `recordNarratedTour`, `createAvatarBridge` |
| `robla/player/visual` | Presenter cursor overlay, kinematics, robot rig, hose arms, Web Audio soundscape |
| `robla/lesson` | `parseShowMd`, `parseCourseGraph`, `resolveSemanticTarget`, `createStrokeEngine`, `createShowMdRuntime` |
| `robla/voice` | `createSpeechEngine`, `prepareSpeech`, `createVoiceListener`, `matchVoiceIntent`, `matchAnswer` |
| `robla/avatar` | `createSkeletalAvatar`, `loadAvatar`, `fitAvatarHead`, `measureStance`, `pickAtlas`, `validateAvatar`, `checkAvatar`, `robotPortraitMarkup` |
| `robla/avatar/layout` | `placeAvatar`, `standAvatar`, `standAvatarPlacement`, `resolvePlacement`, `fitAvatarHead`, `avatarEyes` (placement without the engine) |
| `robla/avatar/pack` | `packAvatar`, `readSkin` |
| `robla/avatar/png` | PNG encoder / decoder |
| `robla/logo` | `createRoblaLogoController`, `randomRoblaLogoDesign`, `buildRoblaLogo`, `ROBLA_LOGO_VIEWBOX`, `ROBLA_LOGO_DEFAULTS` |
| `robla/components` | `<robla-player>`, `<robla-captions>`, `<robla-avatar>`, `<robla-logo>` (needs `@symbiotejs/symbiote`) |
| `robla/components/labels` | `ROBLA_LABELS_EN`, `ROBLA_INSPECTOR_LABELS_EN`, `applyLabels` |
| `robla/components/robla-avatar-inspector` | `<robla-avatar-inspector>`, the configuration editor of a finished avatar (needs `symbiote-ui` too) |

## Browser Player & Recorded Tours

`robla/player` plays compiled projects directly in the browser using text estimates, `speechSynthesis`, or word-aligned audio. `robla/player/recording` adds the robot presenter, synthesized Web Audio gesture sounds, tab video capture, and robot + avatar duet mode (`examples/dialog-tour/`).

See [`docs/player.md`](./docs/player.md) for the full player, recording, duet, lesson, and voice reference.

## Web Components

A page uses Robla as markup: `<robla-player>` (the tour and its control panel, narrated tours included), `<robla-captions>`, `<robla-avatar>` and `<robla-logo>`, built on [Symbiote.js](https://github.com/symbiotejs/symbiote.js) (an optional peer dependency) and linked by a shared `ctx`. They hold no text of their own: labels come from attributes, with an English set shipped. See [`docs/components.md`](./docs/components.md).

## AI-Rigged 2D Avatars

`robla/avatar` renders layered 2D skeletal avatars (`robla-avatar-v2`) on WebGL2 with gaze tracking, physics chains, inner parallax, mood expressions, and speech lip-sync. Characters can be generated layer-by-layer with an image model and rigged, packed (`robla avatar-pack`), and verified (`robla avatar-check`) by an AI coding agent using the bundled skill.

See [`docs/avatars.md`](./docs/avatars.md) for the format specification, framing helpers, and CLI reference.

`robla/scene` places avatars in a layered stage of plates, fog and dust with a parallax camera, drawn in one WebGL2 context and played with `<robla-scene>` or from a tour's `@scene`; see [`docs/scenes.md`](./docs/scenes.md).

## Dynamic Logo

`<robla-logo>` renders the animated `robla` wordmark from bundled open-font outlines without loading external fonts (`examples/logo/`).

## Agent Skill

`robla` ships a standalone agent skill at [`skills/robla/SKILL.md`](./skills/robla/SKILL.md) covering ShowMD v1 authoring, audio alignment, rhythm checks, player integration, and skeletal avatar rigging:

```sh
npx skills add rnd-pro/robla
```

## Documentation

- [ShowMD v1 Format](./docs/showmd-v1.md) — directory layout, frontmatter fields, intents, and timing budgets.
- [Browser Player & Media Runtime](./docs/player.md) — `robla/player`, `robla/player/recording`, duet mode, lessons, and voice.
- [Web Components](./docs/components.md) — `<robla-player>`, `<robla-captions>`, `<robla-avatar>`, `<robla-logo>`, labels, linking, and skins.
- [2D Skeletal Avatars](./docs/avatars.md) — `robla/avatar`, `robla-avatar-v2` format, `avatar-pack`, and `avatar-check`.
- [Dialog Tour Example](./examples/dialog-tour/README.md) — host + dino + robot duet demo.
- [Minimal Tour Example](./examples/minimal-tour/README.md) — offline 2-scene example with detail branch.
- [Agent Skill (`skills/robla/SKILL.md`)](./skills/robla/SKILL.md) — authoring, alignment, validation, and avatar rigging rules.
- [llms.txt](./llms.txt) — resource map and package boundaries for coding agents.
- [Changelog](./CHANGELOG.md) — release history and notable changes.

## License

MIT © [RND-PRO.com](https://rnd-pro.com)

## Related Projects

- [symbiote-ui](https://github.com/rnd-pro/symbiote-ui) — Web Components, presenter cursor, alignment runtime, and WebMCP descriptors.
- [jsda-kit](https://github.com/rnd-pro/jsda-kit) — ESM static generation and SSR toolkit.
- [Symbiote.js](https://github.com/symbiotejs/symbiote.js) — standards-first reactive Web Components framework.

Made with ❤️ by the RND-PRO team
