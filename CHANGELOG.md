# Changelog

All notable changes to `robla` are documented in this file.

## [Unreleased]

### Added
- `robla/avatar`: the greeting wave on demand, without speech: `wave()` and `canWave()` of `createSkeletalAvatar`, and `wave()` of `<robla-avatar>`.
- `robla/avatar`: overrides of a finished avatar (`robla-avatar-overrides` v1): `applyOverrides`, `validateOverrides`, `describeOverrides`, `setOverride`, `createOverrides` and `avatarSha256`, with the bounds in `CHAIN_TUNING`, `PARALLAX_TUNING`, `MOOD_FIELDS` and the runtime effect parameters. Overrides are pinned to the avatar.json hash and refused on a mismatch or a value out of bounds. The physics bounds follow the published avatars: `gravity` 0..1800, `stiffness` 0..600, `damping` 0.01..0.3, `wind` 0..80. `createSkeletalAvatar` takes `sha256` and tunes live with `applyOverrides`; `loadAvatar` returns `sha256`.
- `robla/avatar`: moods and gestures as avatar data (`moods`, `gestures` in `robla-avatar-v2`, over `AVATAR_MOODS` and `AVATAR_GESTURES`); an avatar may add its own states, and `checkAvatar` checks them.
- `<robla-avatar>`: the `overrides` attribute, `applyOverrides()`, `avatar`, `avatarSha256` and the `robla-overrides` event.
- CLI: `robla avatar-overrides <avatar.json> [overrides.json] [--out <merged.json>]`.
- `robla/production`: `checkOverrides` and the `overrides.check` command; the avatar editor's live mode has an inspector that exports `overrides.json`.
- `robla/production`: the `snapshot.pin` and `overrides.save` commands, a workspace writer lock (`avatar.workspace.lock`) and atomic writes; `decision.waive` takes catalog check ids only.
- `<robla-avatar-inspector>` (`robla/components/robla-avatar-inspector`): the configuration editor of a finished avatar, tuning it live with overrides and exporting `overrides.json`; labels in `ROBLA_INSPECTOR_LABELS_EN`. It needs `symbiote-ui`, now an optional peer dependency. The production editor uses the same component.
- Avatar editor: rebuilt on symbiote-ui `panel-layout` with a panel per tool set (layers, viewport, inspector, passport, stages, snapshots, catalog) and a tab per character folder; `robla avatar-editor` takes several folders. The layer tree has the packed rig's layers with visibility toggles and each slot's variants over time with a pick action; the viewport adds an assembled view of the rig at rest and checker, light and dark backgrounds.
- `<robla-avatar>`: `still`, `hiddenLayers` and `atlas`; the adapter's `setHiddenLayers` and `setReducedMotion`. `<robla-avatar-inspector>` groups start collapsed, each with a thumbnail of its layer; `describeOverrides` groups name their `layer`.
- Avatar editor: a sidebar of workspaces (Overview, Sources, Rig, Review, Settings), each with a default layout of panels and a default view (stage lens, viewport mode and background); changes from a person or an agent are kept per character folder and workspace until reset, and switching keeps the character tab; a header with the dynamic robla logo, the folder path and the symbiote-ui theme palette (Chrome-style tabs); a Settings panel (type size, density, viewport zoom, tab screenshots, layout resets). WebMCP `robla_ui_*` tools for the interface: state, workspace and tab selection, panel layout, scale, element inspection, interaction as the agent, and screenshots of the viewport canvas or, once a person allows tab capture, of the page, a panel, an element or a region.
- Avatar editor: allowlisted write commands with revision checks (`if-match`), the matching actions (use a variant, snapshots, save overrides, waive and confirm) and a WebMCP tool per command; an agent's waiver stays proposed until a person confirms it.
- Avatar editor for agents outside the browser: an MCP endpoint (`/mcp`, Streamable HTTP, bearer token kept in the macOS Keychain or `~/.robla/editor-token`; `robla avatar-editor-token`), the `robla_guide` reverse harness, and `robla avatar-editor-mcp`, a stdio bridge that finds the running editor (`robla avatar-editors`, `~/.robla/editors/`) and reconnects after a restart. The editor prefers port 47817, serves each folder from one process, and agents may inventory, judge variants (recorded as the agent's), set stages (never S7 to PASSED or FAILED) and use the interface tools through the open page. The transport, relay, discovery and token store are symbiote-ui's `mcp/http`, `webmcp/relay-*` and `desktop/node`, so the editor needs `symbiote-ui` installed.
- Avatar editor, stage S8: tour checks. A workspace links the tours that use the character (`tour.link`, `tour.unlink`), and `tour.check` runs `robla check` and `robla rhythm` on them as catalog checks (`tour.valid`, `tour.rhythm.<kind>`) with the project's severities and waivers; a rhythm hint below important never blocks. A Tours panel and a Tour workspace, and a WebMCP and MCP tool per command.
- Avatar editor reverse harness: `robla_guide` lists the tools of every stage (from each tool's own `stages`), the agent's next actions from the open issues (recorded issues, base-level gaps, blocking findings, the workflow) apart from what waits for a person or the owner, and each cited skill section once, with Team Memory text from a local copy (`--team-memory`, `ROBLA_TEAM_MEMORY`) or an instruction to read it. Per-stage guide resources (`robla://guide/<workspace>/<stage>`), whose read sets the session's revision. MCP sessions that open the event stream (GET `/mcp`) hear workspace changes (`notifications/message`, and `notifications/resources/updated` for subscribed guides); the stdio bridge passes them on. `issues.list` takes `resolved: true` and the issues panel lists the resolved issues.
- `desktop/`: the Robla Editor desktop app (Tauri 2 on the `symbiote-desktop` plugin of symbiote-ui): runs the editor in its own window, takes page screenshots without a capture prompt and keeps the page working while the window is in the background or covered.
- `robla/avatar`: an avatar's own gestures (`gestures.custom`: timed motions of its inputs), played with `playGesture(name)` and listed by `gestures()`; `baseLevel` lists them as extensions and `checkAvatar` reports a gesture that moves nothing visible (`gesture.flat`). The inspector and the editor's Perform panel have a button per gesture, and agents play them with `robla_ui_avatar_gesture`.
- ShowMD v1: a scene's `gesture` frontmatter names one of its performer's own gestures, played as its line starts (`turn.gesture` in the compiled project and the timeline). `createCast` and the avatar bridge of a narrated tour play it with `playGesture`, which `<robla-avatar>` now has; an avatar without that gesture plays nothing.
- `robla/avatar`: the base standard, one minimum for every avatar whatever its style (`BASE_STANDARD`, docs/avatars.md "Base standard"): the five speech states, the base emotions, blink and breath (`baseLevel(...).motion`) and the mouth mechanics. `mouthMechanics` in `robla-avatar-v2` (`independent`, the default, `jaw`, `anatomical`) and `checkAvatar`'s `mouth` and `mouth.mechanics` finding (catalog `check/mouth.mechanics@1.0.0`): a mechanical jaw moves a part keyed on `mouth.open`, a realistic face drops its jaw within its range, both keep the upper face still and the mouth on the head; what frame swaps draw is left to review. `bipedRig` takes `mouthMechanics`.
- `robla/production`: `base.report` adds `standard`, every criterion with its status (met, missing, review), the workspace ones (`layer.alpha-noise`, `registration.not-on-master`, the rig look) included; `issues.list` and `robla_guide` report missing blink, breath and mouth criteria once, and mouth criteria left to review as waiting for a person. The editor's issues panel lists the standard.
- `bipedRig`: an optional gauge needle (`dial.needle`, `anchors.dial: { pivot, sweep }`) turning about its hub; the felt and paper robots swing it in their `needle-swing` gesture.
- `robla/player`: `buildTimeline` takes `handOf` (who draws a turn's gestures).
- **Page state:** a narrated tour keeps what its clicks did in step with the position. Without `onClick`, `createNarratedTour` now clicks the control itself, as `<robla-player>` did: it dispatches `robla-do` (cancel it to replace the native click), seeking undoes it with `robla-undo` or does the skipped ones, and `@do … click until:<scene id>` takes it back at that scene.
- **Cast:** `@cast` lines in `show.md` name a tour's performers, and `createCast` of `robla/components/cast` shares a narrated tour's speech, moods, music, captions and gaze among their `<robla-avatar>`s. `<robla-avatar>` has `eyeLevel()`.
- ShowMD v1: a locale's `show.md` holds what its scenes share and, with `@track`, `@align` and `@beats`, one continuous track the whole tour plays on, as a song. The compiler shares the track's words among the lines (`track` in the compiled project); `createNarratedTour` plays it with `createTrackClock`, without `recordings`.
- `robla/music`: `analyzeMusic` finds the tempo, the bars and the low, mid and high hits of a track; `robla beats <track.wav> --out <file>` writes them to a file.
- `robla/avatar`: `setMusicClock` lets an avatar dance to those beats in the `groove` of its `avatar.json` (`nod`, `bounce`, `sway`, `hands`, `lift`), on top of its speech, gaze and mood. `<robla-avatar>` takes the clock too.
- `robla/player/visual`: a way longer than 1.5 heights of the scrolled box is flicked: the hand pushes the page once, lets go at full speed, and the page glides to the target and stops softly (`planFlick`). Shorter ways are still pushed by hand. `robla rhythm --page` does not take such a glide for a jump.
- Photoreal humans: [skills/robla/photoreal-human.md](skills/robla/photoreal-human.md), the method of a realistic bust from one generated master and same-image edits, served by the editor's guide through the catalog (`preset/human-photoreal-bust@0.2.0`, `trait/style-photoreal@1.1.0`, recipes `studio-matte`, `jaw-cut`, `edit-layer` and `bust-rig`). `avatars/tools/bust.mjs` (the school teacher's cut tools, shared) adds enclosed-white and see-through matting, run-on of the torso beside the neck, edit layers with a brow keep-out (`editLayer`, `browMask`); `avatars/tools/bust-rig.mjs` (`bustRig`) rigs a bust with a blink of the lids only, mood faces that switch with their own closed mouths and blinks, and long hair bending to the body. `bipedRig` takes an optional `head.smile` closed mood mouth.
- Cyberpunk Woman (`avatars/cyberpunk-woman/build.mjs`): a photoreal bust built that way, with a neon flare and a nod of her own.

### Changed
- `bipedRig` blink: the lids close over the eyes through their opening, a mask the whites, pupils and glints are clipped to, and the pupils keep their size; the felt robot's lids close to the middle of its eyes.
- Avatar editor MCP: the live avatar's perform tools (`robla_ui_avatar_mood`, `robla_ui_avatar_gesture`, `robla_ui_avatar_speak`) are listed and relayed for agents outside the browser too.
- `robla rhythm`: the last cue of a scene counts as shown until the next scene's first cue on another target (the presenter keeps it up), so a closing cue followed by a new scene is no longer `short`; pressing one control again with `@do` is a step, not a `repeat-target`; each hint gives the cue's word and time (`word`, `atMs`).
- `robla/player`: gestures that one hand cannot perform at once are fitted instead of refused: the earlier one is cut short, down to 800 ms (a montage is never cut), and the next starts when it ends. Only a gesture that could not start within its own line is still reported as a collision. A narrated tour counts one hand for the robot and one wand for the avatar.
- `robla/production`: the generator's baseline alpha noise is 20/255 (`ALPHA_NOISE_MAX`, was 8): the build tools clean alpha up to 20, and only faint specks over it, or noise visible in the assembled rig, are the gate finding `layer.alpha-noise@1.2.0`. Passports record the `noiseBaseline` they were measured on and are measured again on another one.

### Fixed
- `robla/avatar`: layers whose opacities add up to 1 (a head per mouth shape) cross-fade, the lowest shown one drawn opaque, so a frame inside a mouth or mood step no longer draws two heads at half opacity and flashes the page through the whole head.
- `robla/avatar`: the layers that share one fade (an open eye: its whites, pupils and rim, whatever their clips) cross-fade as one set against the other alternatives (the closed lids), so a frame inside the blink step draws the open eye whole under the lids at their share and no longer lights the eye up with the whites showing through the pupils.
- `robla/production`: the master's framing check (`framing.edges`) sees a flat studio background as empty, so a candidate generated on white is judged by its figure instead of always touching every edge.
- The school teacher build drops the empty eye-opening layer the blink added to `bipedRig`.
- `robla avatar-check`: `mouth.shapes` counts a mouth position that a warp shapes as well as one drawn in a frame (`check/mouth.shapes@1.1.0`), so a warp-shaped mouth, as the round robot's, is no longer reported with 1 position.
- `robla/avatar`: a partial-body avatar no longer shows a gap between its cut body and the bottom edge of its canvas. Layers that end in a straight bottom cut are found from the atlas alpha; a figure whose cut ends a little above the drawn bottom edge is lowered onto it, and the cut's bottom band is drawn 2 device pixels past the edge through breathing, turns, texture filtering and pixel rounding (`findBottomCuts`, `bottomCutDrop`, `pinBottomCut`). Full-body avatars and other framings draw unchanged.
- `bipedRig`: the pupils close with the eye whites (`irises.blink`), so a blinking eye no longer shows its pupil above the closing white; the optional `head.crown` anchor moves the head layers above it (an antenna, a hat's peak) rigidly with the head there, where the head turn does not reach. The Paper Robla Robot and the Felt Robla Robot builds declare their antenna's crown.
- `robla/player/visual`: the presenters of one page no longer scroll it against each other (at a faster playback rate the page shook and went back): a new scroll ends the one under way, and a gesture to where the page is already heading waits for it instead of stopping it dead.
- `robla rhythm --page` samples a frame after all its animation callbacks, so a smooth scroll is no longer reported as a jump.
- `robla check` of a tour with a `@cast` counts the page's two hands, the robot's and the members' one wand, instead of a hand per performer, so it no longer misses members' gestures that overlap.
- `robla/player/visual`: the click ring on the presenter's arm no longer stays on screen after the click is over.
- `robla/player/visual`: a mark still held while its target moves (a scrolling page) stays one drawing instead of leaving a copy at each position.
- `robla/player/visual`: a click and a selection bring a clipped target into view first, as frames and marks do.
- `robla/player/recording`: a focus frame on the target that the gesture before it framed, marked or selected is not drawn again.

## [0.3.0]

### Added
- `robla/components`: the browser UI as Symbiote.js web components, with `@symbiotejs/symbiote` as an optional peer dependency (the engine entries stay dependency-free); `robla/components/*` registers one component. See `docs/components.md`.
  - `<robla-player>`: the tour and its control panel (`src`, `project` or `player`; `appearance`, `layout`, `hide`; `--robla-*` skins), engine events as `robla-<type>` DOM events, and `narrate(options)` / `record()` for narrated tours.
  - `<robla-captions>`: the subtitle line of the player sharing its `ctx`.
  - `<robla-avatar>`: a skeletal avatar sized by CSS, with atlas density from its size (or `full-atlas`), `view` or `framing` (`reframe()`), `mood`, pointer and tilt `gaze`, and tour following (lip-sync, moods, gestures) through a shared `ctx`; it is also an `avatarAdapter` for narrated tours.
  - `<robla-logo>`: the dynamic logo with design attributes and `next()`.
  - `robla/components/labels`: the components hold no text; `ROBLA_LABELS_EN` and `applyLabels` give the `label-<key>` attributes.
- `robla/player`: `player.speech()`, the speech clock of the line being spoken, for avatar lip-sync from any tour.
- `robla/player/recording`: `loadRecordings(manifestUrl)` reads a narration release for `createNarratedTour`.
- `robla/logo`: `createRoblaLogoController(svg, options)` draws designs into a given `<svg>`; `ROBLA_LOGO_DEFAULTS`.

### Changed
- `createAvatarBridge` lives in its own module (still exported by `robla/player/recording`).
- The standard panel uses icon transport buttons named by labels and the cycling speed button of the lesson panel; its CC button shows by default (`hide="cc"`).
- The examples use the components: `<robla-player>` in the zero-audio, recorded-audio, narrated and dialog tours (`narrate()` in the last two), `<robla-avatar>` in the avatar demo, the narrated tour and both dialog characters, `<robla-logo>` in the logo and dialog examples. The avatar authoring pages (`examples/avatar/check.html`, `live.html`) stay on the engine inputs.

### Fixed
- `avatars/tools/serve.mjs` serves `.svg` as `image/svg+xml`, so the vector avatar's atlas decodes.

### Removed
- **Breaking:** `mountTourPanel` (use `<robla-player>`; `setSkin` becomes page CSS on the element, `targetId` the `data-robla-panel-target` attribute, `onSubtitlesChange` the `robla-subtitles` event) and `createRoblaLogo` (use `<robla-logo>` or `createRoblaLogoController`).

## [0.2.0]

### Added
- `robla/player/frame-export` is exported from the package (`createFrameExport`).
- `robla/logo`: dynamic `robla` logo (`createRoblaLogo(host)`) built from bundled open-font outlines (`src/logo/glyphs.js`, `scripts/build-logo-glyphs.py`), alternating weight with counter-aware letter spacing and an orbiting-connector intro (`examples/logo/`).
- Dialog tour example: the viewer picks the guide (`?guide=host` or `?guide=dino`), a raster dinosaur built by `avatars/jade-dinosaur` from the tools in `avatars/tools`; the other character visits as a round portrait, and both speak recorded lines.
- `robla avatar-check <avatar.json>` (and `checkAvatar` in `robla/avatar`) reports the engine inputs an avatar does not declare or does not show, a flat head turn, states without a face of their own, and missing mouth positions, physics or inner parallax; `AVATAR_INPUTS` and `AVATAR_MOODS` are exported. The sheet `examples/avatar/check.html` shows an avatar's poses, state faces and single layers; `examples/avatar/live.html` plays it through the tour inputs.
- `robla/avatar`: multi-size atlas support (`atlas.density`, `atlas.variants`) with `loadAvatar(url, { pixelsPerUnit, maxTextureSize })` and `pickAtlas`.
- `robla/player`: `mountTourPanel({ onSubtitlesChange })` adds a CC button that hides and shows the subtitles.
- `robla/player/recording`: `createNarratedTour({ avatarAdapter })` and `createAvatarBridge` for external avatars (`setState`, `setSpeechClock`, `onCue`/`onCueEnd`).
- Duet mode (`robotPerforms`, `together`, `wandInk`, `marks: 'turn' | 'keep'`): both performers stay on stage, the active performer draws on top, the waiting robot rests at its dock, and `fadeAccumulatedAnnotations` clears earlier marks.
- Live + pre-recorded voice mixing (`live` recordings), `setupWait: none` for dialog scenes, and per-`persona` overlap checks.
- `robla/player/recording`: `createNarratedTour` plays a compiled, audio-aligned tour with the robot presenter (cues, captions and mouth from the narration position; gesture and press sounds from the presenter) and `recordNarratedTour` captures the tab with its audio. `createTourPresenter` takes `animatedScroll` and `onClick`. `fitNarrationTimings` gives every authored word a span of the recording. Example: `examples/narrated-tour/`.
- `robla/avatar`: WebGL2 layered 2D skeletal avatar engine (`robla-avatar-v2`) with bones, Catmull-Rom warps, parallax turn nodes, hair physics chains, mood expressions, speech lip-sync, `validateAvatar`, `createRig`, and `createPhysics`.
- `robla avatar-pack` (`robla/avatar/pack`, `robla/avatar/png`): packs full-canvas layer PNGs into cropped silhouette meshes and a premultiplied, mipmapped `atlas.png`, with contrast-driven inner parallax weights and gradient `bind` skinning (`{ fade }`, `{ grow }`, `{ near }`, `'rest'`).
- `robla/avatar`: the robot presenter's portrait and lip movement from the speech clock (`mouthOpenForClock`, `mouthFormForState`, `mouthTongueForClock`, `wordOpenings`).
- `robla/lesson` and `robla/voice`: the lesson runtime (lesson ShowMD parser, semantic resolver, stroke engine, runtime) and speech/voice modules (speech engine and text, voice listener, intent and answer matching) moved from symbiote-ui. The runtime hides the cursor overlay by its `robla-presenter-cursor` class.
- `examples/minimal-tour/demo/`: recorded-audio tour page (media clock, compiled project, `?audio=<folder>` to play another release). Fixed: the panel rate was not applied to the audio, so a 1.3x tour played at 1x; source errors are reported as `error` instead of `blocked`.
- `robla/player/visual` is exported from the package. Fixed: a media or TTS clock now keeps the tour running by wall time after the last clip until the timeline ends (trailing cues fire); blocked autoplay pauses the tour and emits `blocked`. CI runs `npm ci` before the tests.
- `robla/player/visual`: presenter cursor, rig, hose and rig routing moved from symbiote-ui as plain DOM/SVG modules (no Symbiote runtime). Contract identifiers are `robla-*`. The cursor overlay keeps the legacy `symbiote-presenter-cursor` class so host CSS still matches until hosts switch.
- `robla/player` (stage 2, recorded audio): `createMediaClock` plays recorded narration through one media element, so the tour position and cue timing follow `audio.currentTime`. `buildTimeline` accepts `timings` (per-turn word times), and `timingFromAlignedSequence` reads them from an aligned sequence. `createSpeechClock` (stage 2b) times browser TTS (`speechSynthesis`) from word `boundary` events, falling back to the estimate when a voice sends none. Limits: seeking restarts the turn it lands in, and the rate applies from the next turn.
- `robla/player` (stage 1): dependency-free browser tour player. Headless `createTourPlayer` (transport, 1x/1.3x/1.5x/2x, seek, next/previous turn, cue events), `createDomPresenter` (focus frame and scroll via `data-tour` or CSS targets), `mountTourPanel` (Shadow DOM controls and subtitles themed by CSS variables). Demo: `examples/zero-audio-tour/demo/`.
- `robla/timing` module (browser-safe `estimateNarrationTimings`), split out of `align.js`.
- Multi-mode narration support (`narration: text`, `tts`, and `audio`) with deterministic word-timing estimation (`estimateNarrationTimings`) so zero-audio and browser-TTS tours work with `check`, `rhythm`, and `compile`.
- `robla init [--mode text|tts|audio]` CLI command to scaffold a starter ShowMD v1 tour catalog offline.
- `robla compile`, `robla manifest`, and `robla export --format vtt|srt` CLI commands, plus `robla/captions` (`buildCaptionCues`, `formatWebVtt`, `formatSrt`).
- `robla --version` / `-v` flag, `robla rhythm --strict` CI exit gate, and `robla check --locale` / `--require-audio` / `--json` flags.
- `checkShowCatalog` high-level catalog validator in `robla/check` (and root export).
- Self-contained offline examples in `examples/zero-audio-tour/` (1-file zero-audio quickstart) and `examples/minimal-tour/` (2 audio-aligned scenes + `details.show.md` branch + `run.mjs`).
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) across Node.js 20 and 22.

### Changed
- Dialog tour example: the host's atlas is a lossless WebP, 3.5 MB instead of 7.6 MB.
- Dialog tour example: the host's brows follow her mood and show faintly through the fringe.
- `robla/player/visual`: the scroll that reveals a clipped focus target is animated with the presenter's pointer, and the area above the player keeps its top edge.
- Dialog tour example: the host's captions on a light plate with the current word in her accent colour; the player turns light again before the avatar scene.
- `robla/player/visual`: before it frames a target that is clipped by a scroll container or the player, the tour presenter scrolls it into view.
- Dialog tour example: rounded window and cards, character cards with captions on top, the caption under the avatar.
- `robla/avatar`: the body and the hands follow their targets with less smoothing.
- `robla/avatar`: `lookAt(x, y, gaze)` takes a separate point for the eyes, and the eyes follow it faster.
- `robla/player/recording`: with `together`, the robot flies back to its rest point when the avatar takes the stage.
- `robla/player/visual`: the free wand's tip, collar and ripple take the colour of its marks (`--sn-presenter-marker`).
- `robla/avatar`: each state poses the hands (`arm.l.wave`, `arm.r.wave`), and they move a little while it speaks. A scene's `mood` front matter reaches the compiled turn, and `createNarratedTour` shows it on the avatar during that line.
- `robla/avatar`: `setView(view)` on a skeletal avatar changes the shown region later.
- `robla rhythm --page <url>` plays the tour of a page in headless Chrome and reports scroll jumps and bounces (`src/rhythm-live.js`).
- `robla/player/recording`: `createNarratedTour({ scrollAnchor })` names what a scroll brings into view for a target; marks, like frames, scroll to a clipped target before they are drawn. Fixed: the dialog tour page scrolled to a section on its own and jumped against the presenter's scroll.
- `robla/avatar`: `createSkeletalAvatar({ view })` shows a chosen region of the avatar, so a pose that reaches past its canvas is not cut and the figure can sink into the page's bottom edge.
- `robla/player/visual`: each part of a presenter's layer keeps a fixed level, bottom to top: frames, marks, the click halo, the hand (hose, wand or robot arms, now `.pc-hand`), the cursor, the robot's body, its speech. The hand used to be inserted under everything, so a wand drew beneath its own marks.
- `robla/player/visual`: hand-drawn marks read better. The question mark is a hook and a stem with a separate dot the pen taps once the stroke is done, the check is a short stroke down and a long bowed one up, both larger beside a line of text, and the underline is one pass with a short flick instead of retracing itself.
- Updated `DEFAULT_COMPILE_TIMING` budgets based on live presenter timings: `speech.select` (`leadMs: 1250`, `gestureDurationMs: 1000`) and `markerGestureMs` (`route: 2000`, `parallel-route: 3200`, `number: 1200`).
- `localeFromLang` and `checkShowMdScene` now accept any valid BCP-47 primary language subtag by default unless the host provides a `supportedLocales` allowlist.
- `analyzeTourRhythm` and CLI `rhythm`/`compile` auto-detect the catalog locale when only one locale is present.

### Fixed
- The robot's arms took the accent colour as their outline when the host set no theme, so they wore an orange halo; the overlay now resolves its colours once (`--robla-paper`, `--robla-ink`, `--robla-accent`, `--robla-marker`, `--robla-click`) from the host's `--presenter-hose-*` or `--sn-sys-*` tokens and defaults to ink on white paper. The click ripple and the marker ink had no colour without a host theme.
- Avatar lip movement: `happy`, `hint` and `wrong` no longer lock the mouth in one shape while it speaks; the vowels choose it and the state shows when silent and in the mouth's corners. The English "ai" sound ("Hi", "my", "light") opens the mouth wide.
- `robla/player` resolved a speech anchor by searching its quote text; a compiled cue now carries `timing.at.wordIndex` and the timeline uses that word. A speech anchor that points at no word throws instead of silently moving the cue to the start of its turn.
- Gestures of the presenter hand (one exclusive collision domain) could overlap in time without an error. `robla check` now compiles the locale when every turn has measured audio and reports each overlap at the cue's line in the ShowMD source; `createNarratedTour` refuses such a timeline (estimated timings without audio are not checked). Two sample scripts were adjusted to their own timing (`examples/narrated-tour`, `examples/minimal-tour`); no words changed.
- `robla/player` ignored cue refinements kept beside the cells (`script.metadata.*.directives`); timeline events now carry `refinements`, so `@select … text:` selects its phrase.
- `robla/player` started every cue `leadMs` after its anchor word instead of before it, so gestures trailed the narration by seconds. A turn whose setup cue starts before its narration now waits for it (`leadInMs`), in the media and speech clocks too.
- Fixed `robla align` argument validation so missing `<audioFile>` or `--out` properly fails instead of resolving `""` to `process.cwd()`.
- Fixed `robla check` so catalog-level errors (folder/id mismatch, duplicate order, missing directory, or empty catalog) fail with a non-zero exit code.

## [0.1.0]

- Initial open-source release: ShowMD v1 parser, catalog reader, OpenRouter ASR aligner, content-addressed `.mp3`/`.opus` manifest builder, presentation compiler, static rhythm analyzer (including nested/same-zone `repeat-target` detection), CLI, and bundled `skills/robla/SKILL.md` agent skill.
