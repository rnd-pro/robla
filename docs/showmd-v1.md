# ShowMD v1 Format

ShowMD v1 stores each guided scene in a standalone Markdown file under a locale directory:

```text
<catalog>/
  <locale>/
    010-overview/
      main.show.md
      details.show.md   # optional branch
    020-architecture/
      main.show.md
```

Folders prefixed with `_` and scenes with `draft: true` in frontmatter are skipped during discovery and compilation. Folder prefixes (`NNN-`) determine scene order and must be unique per locale; the slug after `NNN-` must match frontmatter `id` and heading `[id | ...]`.

## Scene Structure

```markdown
---
id: architecture
lang: en-US
showmd: v1
speechWait: explicit
title: Architecture
projectId: directions/applied-ai
chat: Reviewing the service topology.
---

## [architecture | mode=read] Architecture
@audio ../../../audio/voice/<revision>/clips/02-architecture-<sha>.mp3
@align ../../../audio/voice/<revision>/aligned/02-architecture.json

<!-- @go directions/applied-ai -->The request enters through the API gateway.
<!-- @show media/applied-ai/image/topology -->This diagram shows how queues and workers connect.
```

## Frontmatter Fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Scene identifier; matches folder name without `NNN-` prefix |
| `lang` | yes | BCP-47 language tag (`en-US`, `ru-RU`, `es-ES`, `de-DE`, etc.) |
| `showmd` | yes | Format version (`v1`) |
| `chat` | yes | Short chat line shown when the scene begins |
| `narration` | no | `text` (default when no `@audio` is present), `tts` (browser/runtime TTS), or `audio` (requires `@audio` and `@align`) |
| `speechWait` | no | `explicit` (default: visual cues run alongside speech unless `wait:yes`) or `all` (pause speech before cues unless `wait:no`) |
| `title`, `period`, `projectId` | no | Card metadata for host UI |
| `actionLabel` | when `details.show.md` exists | Button label for opening the detail branch |
| `act` | no | Dialogue act tag (`explain` by default) |
| `persona` | no | The scene's performer (see `@cast` below) |
| `mood` | no | The performer's state while it says the scene (`happy`, `hint`, `wrong` or one of its avatar's own `moods`) |
| `gesture` | no | One of the performer's own gestures (`gestures.custom` of its avatar), played as the line starts; an avatar without it plays nothing |
| `draft` | no | `true` excludes the scene from compilation |

## `show.md`: Shared Settings and a Track

An optional `<locale>/show.md`, beside the scene folders, holds what the scenes of that locale share. Its front matter takes `showmd: v1`, `title`, and the scene fields `lang`, `narration`, `speechWait`, `setupWait` and `chat`; a scene's own field wins. Every scene file still declares `showmd: v1`.

```markdown
---
showmd: v1
title: A song tour
setupWait: none
chat: A song tour.
---

@track https://example.com/song.mp3
@align ../../words.json
@beats ../../music.json
```

`@track` is the URL of one continuous track the whole tour plays on, and `@align` its aligned sequence (`robla align`); `@beats` (`robla beats`) is optional. Paths are relative to `show.md`. The compiler shares the measured words among the lines in scene order, parts two lines in the middle of the pause between them, and writes the result as `track` in the compiled project. At least 80% of the script, and half of every line, has to be heard in the track. Such a tour has no detail branches and no scene audio.

`@cast <name> <avatar.json URL> [lead]` names a performer of the tour; one line is the lead's. A scene's `persona` is then one of these names, `robot` (the tour's presenter) or `all`. `robla check` then counts one hand for the robot (the lines of `robot` and `all`) and one wand that every member draws with. The compiler writes the list as `cast` in the compiled project; the page gives each member a place (see [components.md](components.md#cast)).

`@scene <path>` names the tour's stage: the `scene.json` of a scene folder (`robla-scene-v1`, or v0 read as v1; see [scenes.md](scenes.md)), relative to `show.md`. The compiler writes `scene: { src, sha256 }` into the compiled project and refuses a missing or invalid scene, a `line` cue whose turn is not a turn of the tour or is spoken by another persona, a speaking actor that is not in the `@cast`, and an actor whose local `@cast` avatar is another avatar or build; `robla check` reports these and the scene's file findings.

## Detail Branches (`details.show.md`)

An optional `details.show.md` file placed inside the same scene folder defines an on-demand branch:

- Its `main.show.md` frontmatter must specify `actionLabel`.
- `compileShowCatalog` links the main scene entry via `branchId` and generates a `return` anchor pointing back to the parent scene (`short.after.<parentId>`).

## Commands

```text
<!-- @intent target [argument] [key:value ...] [policy:required|optional] -->
<!-- @select target [as:underline] [key:value ...] -->spoken phrase<!-- /select -->
```

- Exactly one command before the first spoken word defines scene setup and settles before narration starts.
- Subsequent commands attach to the next spoken word (or wrapped phrase for `@select`).
- Supported intents: `@go`, `@show`, `@mark`, `@select`, `@do`, `@media`.
- Supported wait modifiers: `wait:no` (parallel with speech) and `wait:yes` (pause speech until cue settles).
- Supported marker shapes (`@mark`): `oval`, `arrow`, `underline`, `route`, `parallel-route`, `number`.
- Supported media options (`@do`, `@media`): `frames`, `final`, `hold`, `mode`, `play:settle`, `safe`, `actions`, `persistent`, `until:turn-end`.
- `@do target click until:<scene id>` takes the click back when that later scene starts. In a narrated tour, what clicks did follows the position (see [player.md](player.md#clicks-and-seeking)).

## Default Compile Timing Budgets (`DEFAULT_COMPILE_TIMING`)

`compileShowCatalog` emits `workspace-presentation-authoring-project-v2` cells with default gesture and lead-in budgets calibrated from real browser presenter timings (all values can be overridden via the `timing` option):

| Category | Key | `gestureDurationMs` | `leadMs` |
|---|---|---:|---:|
| Setup (before word 0) | `navigate` | 5800 | 6400 |
| Setup (before word 0) | `focus`, `annotation` | 3050 | 3650 |
| Setup (before word 0) | `select` | 3150 | 3750 |
| Setup (before word 0) | `click` | 3300 | 3900 |
| Speech-anchored | `focus` | 1200 | 1450 |
| Speech-anchored | `annotation` (plain) | 1200 | 1500 |
| Speech-anchored | `select` | 1000 | 1250 |
| Speech-anchored | `click`, `navigate` | 800 | 1050 |
| Paired scroll cell | `scroll` | 1000 | `cue.leadMs + 1200` |
| Markers (`@mark`) | `oval`, `parallel-route` | 3200 | 3500 |
| Markers (`@mark`) | `underline`, `arrow`, `route` | 2000 | 2300 |
| Markers (`@mark`) | `number` | 1200 | 1500 |

For `@media` gallery montages with `frames` and `hold`, `gestureDurationMs` is computed as `frames.length * (hold + 900)`.

## Narration Modes, Audio, and Alignment Contract

ShowMD v1 supports three narration modes via the optional `narration` frontmatter field:

- **`text`** (default when neither `@audio` nor `@align` is present) — zero-audio walkthrough with deterministic reading-cadence timings (`estimateNarrationTimings`).
- **`tts`** — browser or runtime text-to-speech without pre-recorded clips; uses estimated word timings during static validation and rhythm checks.
- **`audio`** — finished `.mp3` or `.opus` recordings paired with word-aligned JSON (`workspace-aligned-sequence-v3`) and a release `manifest.json`. Audio synthesis stays outside compilation.

`robla check` / `checkShowCatalog` verifies that:

1. Catalog structure is valid (unique folder ordering, matching folder slug and `id`, present `main.show.md`).
2. Scene syntax, narration mode declarations, and host targets resolve for the scene locale.
3. Cross-page targets are preceded by `@go <page>`.
4. In `audio` mode (or when `--require-audio` / `requireAudio: true` is passed): `@audio` and `@align` are both present, spoken narration matches `speechSha256` recorded in `manifest.json`, and aligned words cover at least 75% of authored words via edit-distance pairing.
5. Adjacent anchors leave at least 800 ms before the next cue or scene end (using aligned word times in `audio` mode or estimated cadence in `text`/`tts` mode).
