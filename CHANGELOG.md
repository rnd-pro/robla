# Changelog

All notable changes to `robla` are documented in this file.

## [Unreleased]

### Added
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
