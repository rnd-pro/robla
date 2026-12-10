# Dialog Tour Example

The host asks, the robot answers: both stay on stage, she marks with her wand while the robot waits at its rest point, off her drawings, and the robot demonstrates (`robotPerforms` with `together: true`, given to `<robla-player>`'s `narrate()`). The scenes use `setupWait: none`, so the lines follow each other without a pause.

The page starts with a choice of guide, the host or a dinosaur (`assets/dino/`, built by
`DINO_OUT=examples/dialog-tour/assets/dino node avatars/jade-dinosaur/build.mjs`). The choice is part of the address:
`?guide=host` or `?guide=dino` opens the tour with that guide, and the browser's back and forward move between the
choices. The menu (or, for a named guide, that guide's still in `assets/` while the tour loads) is on screen from the first paint: a small script in
the page takes the choice while the modules and data are still arriving. The picked character leads: it takes the stage, speaks the `persona: host` lines and supplies the portrait and
layer sheet the tour shows. The other one appears inside the page as a round portrait and speaks `persona: guest`, so
the lines of that scene and of its introduction must fit either character. Both characters are `<robla-avatar>` elements: the lead's covers the whole frame under the header, and its `framing` keeps the figure on its stand as the window changes. The library drives one avatar adapter and the
robot; the page shares that adapter out between the two avatars by the turn's performer.

Only the presenter scrolls the page: `scrollAnchor` brings the section around a control into view.

Serve the repository root over HTTP and open `/examples/dialog-tour/`. After changing a scene, a recording or the
layout, play both guides through the rhythm check, which reports scroll jumps and bounces:

```sh
node ../../bin/robla.js rhythm scenes --locale en --strict --page "http://localhost:<port>/examples/dialog-tour/?guide=host"
```

After editing a scene or replacing its narration, from this folder:

```sh
node ../../bin/robla.js manifest audio/rev2 --voice demo --locale en --catalog scenes
node ../../bin/robla.js check scenes --require-audio
node ../../bin/robla.js compile scenes --locale en --require-audio --out compiled.json
```

The voices show both narration modes. Recorded lines are generated with `google/gemini-2.5-pro-tts` through OpenRouter and aligned with `robla align`: the host's as the lead (voice `Kore`, in `audio/rev2/`), her line as the guest (`audio/host1/`), the dinosaur's (voice `Puck`, in `audio/dino1/`), and the robot's (in `audio/robot1/`). All lines of a character in a folder are generated in one take and cut apart so the voice stays consistent from line to line; a robot turn without a recording is spoken live by the browser (`recordings[id].live`).

While the host speaks she looks at the viewer, a little to alternating sides, as her line begins and after each phrase, then at what her wand shows, and nods on every third word.

The shared tour panel is mounted before playback. The script's skin cue updates its
theme in place. The bundled avatar assets include the generated portrait, a view
of the layers, and the rig and atlas used by the animated host.

Give `<robla-player>` a `data-robla-panel-target` id to address it in ShowMD, for example
`<!-- @show tourPlayer -->`. The visual presenter also reserves the panel's
visible area when placing gestures for content behind it.
