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

Folders prefixed with `_` and scenes with `draft: true` in frontmatter are skipped during compilation.

## Scene Structure

```markdown
---
id: architecture
lang: ru-RU
showmd: v1
speechWait: explicit
title: Architecture
projectId: directions/applied-ai
chat: Reviewing the service topology.
---

## [architecture | mode=read] Architecture
@audio ../../../audio/barzana-2/<revision>/clips/02-architecture-<sha>.mp3
@align ../../../audio/barzana-2/<revision>/aligned/02-architecture.json

<!-- @go directions/applied-ai -->The request enters through the API gateway.
<!-- @show media/applied-ai/image/topology -->This diagram shows how queues and workers connect.
```

## Frontmatter Fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Scene identifier; matches folder name without `NNN-` prefix |
| `lang` | yes | BCP-47 language tag (`ru-RU`, `en-US`, `es-ES`) |
| `showmd` | yes | Format version (`v1`) |
| `chat` | yes | Short chat line shown when the scene begins |
| `speechWait` | no | `explicit` (default: visual cues run alongside speech unless `wait:yes`) or `all` (pause speech before cues unless `wait:no`) |
| `title`, `period`, `projectId` | no | Card metadata for host UI |
| `actionLabel` | when `details.show.md` exists | Button label for opening the detail branch |
| `act` | no | Dialogue act tag (`explain` by default) |
| `draft` | no | `true` excludes the scene from compilation |

## Commands

```text
<!-- @intent target [argument] [key:value ...] [policy:required|optional] -->
<!-- @select target [as:underline] [key:value ...] -->spoken phrase<!-- /select -->
```

- One command before the first spoken word defines scene setup and finishes before narration starts.
- Subsequent commands attach to the next spoken word (or wrapped phrase for `@select`).
- Supported intents: `@go`, `@show`, `@mark`, `@select`, `@do`, `@media`.
- Supported wait modifiers: `wait:no` (parallel with speech) and `wait:yes` (pause speech until cue settles).
- Supported marker shapes (`@mark`): `oval`, `arrow`, `underline`, `route`, `parallel-route`, `number`.
- Supported media options (`@do`, `@media`): `frames`, `final`, `hold`, `mode`, `play:settle`, `safe`, `actions`, `persistent`, `until:turn-end`.

## Audio and Alignment Contract

Audio synthesis stays outside compilation. Each scene references a finished audio clip (`.mp3` or `.opus`) and its word-aligned JSON (`workspace-aligned-sequence-v3`). `robla check` verifies that:

1. Scene syntax and host targets resolve for the scene locale.
2. Cross-page targets are preceded by `@go <page>`.
3. Spoken narration matches `speechSha256` recorded in the release `manifest.json`.
4. Aligned words cover at least 75% of authored words via edit-distance pairing.
5. Adjacent anchors leave at least 800 ms before the next cue or scene end.
