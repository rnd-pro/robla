# Minimal Tour Example

A self-contained 2-scene English ShowMD v1 tour with a detail branch (`details.show.md`), aligned word timestamps, and a content-addressed `manifest.json`. Works completely offline with zero API keys.

## Try it with the CLI

From the repository root:

```sh
node ./bin/robla.js inspect ./examples/minimal-tour/scenes
node ./bin/robla.js check ./examples/minimal-tour/scenes
node ./bin/robla.js rhythm ./examples/minimal-tour/scenes --strict
node ./bin/robla.js compile ./examples/minimal-tour/scenes --locale en --out /tmp/minimal-tour.json
```

## Try it programmatically

```sh
node ./examples/minimal-tour/run.mjs
```

## Layout

```text
examples/minimal-tour/
  audio/
    voice-demo/
      rev1/
        aligned/         # workspace-aligned-sequence-v3 word timestamps
        clips/           # placeholder .mp3 files referenced by manifest.json
        manifest.json    # canonical SHA-256 audio release manifest
  scenes/
    en/
      010-welcome/
        main.show.md     # primary scene with @go, @show, and @select cues
        details.show.md  # optional branch opened via actionLabel
      020-workflow/
        main.show.md     # second scene using @go, @mark, and @media cues
  run.mjs                # end-to-end check + rhythm + compile script
```
