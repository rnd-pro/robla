# Changelog

All notable changes to `robla` are documented in this file.

## [Unreleased]

### Added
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
- Updated `DEFAULT_COMPILE_TIMING` budgets based on live presenter timings: `speech.select` (`leadMs: 1250`, `gestureDurationMs: 1000`) and `markerGestureMs` (`route: 2000`, `parallel-route: 3200`, `number: 1200`).
- `localeFromLang` and `checkShowMdScene` now accept any valid BCP-47 primary language subtag by default unless the host provides a `supportedLocales` allowlist.
- `analyzeTourRhythm` and CLI `rhythm`/`compile` auto-detect the catalog locale when only one locale is present.

### Fixed
- Fixed `robla align` argument validation so missing `<audioFile>` or `--out` properly fails instead of resolving `""` to `process.cwd()`.
- Fixed `robla check` so catalog-level errors (folder/id mismatch, duplicate order, missing directory, or empty catalog) fail with a non-zero exit code.

## [0.1.0]

- Initial open-source release: ShowMD v1 parser, catalog reader, OpenRouter ASR aligner, content-addressed `.mp3`/`.opus` manifest builder, presentation compiler, static rhythm analyzer (including nested/same-zone `repeat-target` detection), CLI, and bundled `skills/robla/SKILL.md` agent skill.
