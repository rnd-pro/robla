# Narrated Tour Example

One scene with a finished narration and measured word times, played by the robot presenter and recorded as a video with sound.

Serve the repository root over HTTP and open `/examples/narrated-tour/`. The panel (`<robla-player>`, whose `narrate()` runs the tour) plays it; **Record** asks for the current tab (enable tab audio) and saves the video.

After editing the scene or replacing the narration, from this folder:

```sh
node ../../bin/robla.js manifest audio/rev1 --voice demo --locale en --catalog scenes
node ../../bin/robla.js check scenes --require-audio
node ../../bin/robla.js compile scenes --locale en --require-audio --out compiled.json
```

The narration is a placeholder synthesized with a system voice.
