# Dialog Tour Example

The host asks, the robot answers: both stay on stage, she marks with her wand while the robot waits at its rest point, off her drawings, and the robot demonstrates (`robotPerforms` with `together: true` in `createNarratedTour`). The scenes use `setupWait: none`, so the lines follow each other without a pause.

Serve the repository root over HTTP and open `/examples/dialog-tour/`.

After editing a scene or replacing its narration, from this folder:

```sh
node ../../bin/robla.js manifest audio/rev2 --voice demo --locale en --catalog scenes
node ../../bin/robla.js check scenes --require-audio
node ../../bin/robla.js compile scenes --locale en --require-audio --out compiled.json
```

The two voices show both narration modes. The host's lines are pre-generated with `google/gemini-2.5-pro-tts` (voice `Kore`) through OpenRouter and aligned with `robla align`. The browser speaks the robot's lines live (`recordings[id].live`); their recordings are placeholders synthesized with a system voice, used only for the recorded video (`?record`) and left out of published builds.

While the host speaks she looks at the viewer, a little to alternating sides, as her line begins and after each phrase, then at what her wand shows, and nods on every third word.

The shared tour panel is mounted before playback. The script's skin cue updates its
theme in place. The bundled avatar assets include the generated portrait, a view
of the layers, and the rig and atlas used by the animated host.

Give `mountTourPanel` a `targetId` to address it in ShowMD, for example
`<!-- @show tourPlayer -->`. The visual presenter also reserves the panel's
visible area when placing gestures for content behind it.
