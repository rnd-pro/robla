# Robla web components on Symbiote.js

Robla's browser UI becomes a set of Symbiote.js web components that a page uses as plain markup: `<robla-player>`, `<robla-captions>`, `<robla-avatar>` and `<robla-logo>`. The engine stays framework-free: parser, compiler, timeline, clocks, the tour player core, the WebGL avatar renderer and the robot presenter visuals keep their current modules and are what the components drive.

## Decisions

- Scope: the UI layer only. The components wrap the engine; the robot presenter overlay, cursor, hose arms and attention visuals stay engine modules (the narrated mode of `<robla-player>` drives them).
- API: `mountTourPanel` and `createRoblaLogo` are replaced by the components (breaking, version 0.3.0). The headless engine API stays public: `createTourPlayer`, clocks, `createNarratedTour`, `loadAvatar`, `createSkeletalAvatar`, `fitAvatarHead` and the rest.
- Dependency: `@symbiotejs/symbiote` ^3 as a peer dependency (and a dev dependency for tests). Only the new `robla/components` entry imports it; every engine entry stays dependency-free.
- Consumers: the robla examples and robla-site move onto the components in the final stages.
- Labels: components hold no text; robla ships an English label set as data (`robla/components/labels`) that a page applies in one call or writes as attributes, and the examples use it.

## Components

All are registered by importing `robla/components` (or one component module each, for pages that need only one). User-facing text comes from host attributes, never from the components.

- `<robla-player>` - owns a tour: loads a compiled project (`src` attribute, or the `project` property), builds the timeline, clocks and presenter, and renders the control panel in Shadow DOM: transport, progress or steps, rate, the details branch button and the subtitles toggle. Attributes: `src`, `appearance` (`standard` | `lesson`), `layout` (`fixed` | `inline`), hidden controls, label attributes. Skins stay `--robla-*` custom properties. Exposes the engine as `.player` and dispatches DOM events (`robla-cue`, `robla-turn`, `robla-state`, `robla-end`). A `narrated` mode takes per-turn recordings and runs `createNarratedTour` with the robot presenter.
- `<robla-captions>` - the subtitle line with the current word marked, following a player. Usable inside the panel or anywhere on the page.
- `<robla-avatar>` - a WebGL2 avatar canvas: `src` (avatar.json), the shown region (`view`), head framing (`face`, head-fit area), atlas density from its own size, reduced motion, pointer gaze, and lip-sync and cue gestures from a player (it becomes the player's avatar adapter). Replaces robla-site's own avatar-stage plumbing.
- `<robla-logo>` - the dynamic logo with its intro; design attributes, `.next()` for a new design.

Linking: components that follow a player share its state through a Symbiote shared context named by the `ctx` attribute (`<robla-player ctx="tour">`, `<robla-captions ctx="tour">`, `<robla-avatar ctx="tour">`), so a page lays them out anywhere without wiring code. A component inside a player finds it without `ctx`.

## Stages

1. Foundation: done. `@symbiotejs/symbiote` ^3.11.5 is an optional peer dependency (engine-only users install nothing) and a dev dependency; `robla/components` and `robla/components/labels` are exported; labels are `label-<key>` attributes, with `ROBLA_LABELS_EN` and `applyLabels(element, labels)` shipped as data. Component tests run in Node on Symbiote's `SSR.init()` environment over the existing linkedom dev dependency (no browser test dependency in robla); the first component tests come with stage 3 (the logo needs a browser canvas). The `ctx` attribute also sets the inherited `--ctx` custom property, so components inside a player (its shadow root included) join its context without wiring; `<robla-player>` will name a context itself when the page gives none.
2. `<robla-logo>`: done. Light DOM `<svg>` with `role="img"`, named by `label-logo`; `mode`, `tilt`, `jitter`, `air` and `gap` attributes (defaults in `ROBLA_LOGO_DEFAULTS`) redraw the current design; `no-intro` skips the intro; `.next()`, `.show(design)` and `.design`. A click to redraw stays with the page (the dialog example wraps the logo in its own button), so the component adds no interactive role. `createRoblaLogo` became `createRoblaLogoController(svg, options)` in `robla/logo`: it draws into a given `<svg>` and holds no text. Single component modules are exported as `robla/components/*`. The logo and dialog-tour examples use the component (import map for Symbiote); README, CHANGELOG and `llms.txt` still name `createRoblaLogo` until stage 6.
3. `<robla-player>` and `<robla-captions>`: the standard and lesson panels, skins, branches, subtitles; `mountTourPanel` removed.
4. `<robla-avatar>`: canvas, atlas density, framing, gaze, lip-sync and cue gestures from a player.
5. Narrated and duet modes in `<robla-player>`: recordings, the robot presenter, avatar performers (`together`, `robotPerforms`), marks, recording and frame export hooks.
6. Docs: README, `docs/player.md`, `docs/avatars.md`, `skills/robla/SKILL.md`, `llms.txt`, CHANGELOG, version 0.3.0.
7. robla examples on the components (minimal, zero-audio, narrated, dialog, avatar, logo).
8. robla-site on the components: the dialog tour (player, captions, both avatars, logo), the catalog avatar stage and the sidebar logo; the robla pin bumped.

