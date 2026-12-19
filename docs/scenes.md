# Scenes (`robla-scene-v1`)

A scene is a stage of painted plates, avatars and atmosphere drawn in one WebGL2 context: a camera dolly and pan with parallax by depth, layers that cross in front of an actor, fog and dust, pointer sway and optional device tilt, timed cues for the actors, and an optional sound of its own (ambience, placed one-shots and gesture foley, ducked under speech). `robla/scene` plays it without any authoring code; a ShowMD tour can name it as its stage with `@scene`.

## Files

A scene is a folder that moves as a whole. Every path in `scene.json` is relative to it and stays inside it:

```text
clay-forest/
  scene.json                  the document
  layers/<asset>.webp         plates and their smaller variants
  posters/<composition>.webp  the composed rest frame per composition
  avatars/<avatarId>/         a packed avatar: avatar.json and its atlases
  sounds/<clip>.m4a           sound clips (optional)
```

## Document

```jsonc
{
  "schemaVersion": "robla-scene-v1",
  "id": "clay-forest",
  "durationMs": 24000,
  "loop": true,
  "assets": [{ "id": "far-trees", "src": "layers/far-trees.webp", "width": 3072, "height": 1300, "sha256": "...", "origin": "generated",
               "variants": [{ "src": "layers/far-trees-1536.webp", "width": 1536, "height": 650 }] }],
  "layers": [{ "id": "far-trees", "asset": "far-trees", "depth": 14, "x": -300, "y": 60, "width": 2200,
               "keys": [{ "atMs": 0, "dx": 0 }, { "atMs": 12000, "dx": -80, "opacity": 0.8 }] }],
  "actors": [{ "id": "crow", "avatar": "clay-crow-01", "src": "avatars/clay-crow-01/avatar.json", "sha256": "...",
               "depth": 3, "x": 1040, "bottom": 880, "height": 640, "mood": "idle", "gaze": "pointer" }],
  "atmosphere": {
    "clear": [0.84, 0.72, 0.6],
    "haze": { "colour": [0.86, 0.78, 0.68], "perDepth": 0.035, "max": 0.55 },
    "fog": [{ "id": "fog-far", "depth": 10, "colour": [0.9, 0.84, 0.76], "band": [0.6, 0.16, 0.85], "drift": 0.04 }],
    "dust": [{ "id": "motes", "depth": 2.2, "count": 160, "size": [2, 6], "colour": [1, 0.95, 0.8], "drift": [0.01, -0.02] }]
  },
  "cues": [
    { "id": "smile", "atMs": 1500, "kind": "mood", "actor": "crow", "value": "happy" },
    { "id": "hello", "atMs": 2000, "kind": "line", "actor": "crow", "turn": "010-hello" }
  ],
  "interaction": { "pointer": { "reach": 40 }, "tilt": { "reach": 30, "optional": true } },
  "compositions": {
    "desktop": { "stage": { "width": 1600, "height": 900 }, "restAtMs": 0,
                 "camera": { "focusDepth": 3, "keys": [{ "atMs": 0, "x": -120, "y": 0, "z": 0 }] } },
    "portrait": { "maxAspect": 0.8, "stage": { "width": 900, "height": 1600 }, "restAtMs": 0,
                  "camera": { "focusDepth": 3, "keys": [{ "atMs": 0, "x": -60, "y": 0, "z": 0 }] },
                  "place": { "crow": { "x": 470, "bottom": 1460, "height": 980 } } }
  },
  "motion": { "reduced": { "dust": "still" } },
  "fallback": { "posters": { "desktop": "posters/desktop.webp", "portrait": "posters/portrait.webp" } },
  "sound": {
    "duck": { "gain": 0.4, "attackMs": 250, "releaseMs": 900 },
    "clips": [{ "id": "bird-1", "src": "sounds/bird-1.m4a", "durationMs": 2079, "sha256": "...", "origin": "synthesized", "note": "..." }],
    "tracks": [{ "id": "birds", "gain": 0.9, "duck": true }],
    "sources": [{ "id": "bird", "track": "birds", "clips": ["bird-1"], "trigger": "random", "every": [5000, 11000],
                  "at": { "x": 330, "y": 230, "depth": 6 }, "range": 6, "vary": { "gain": [0.6, 1], "pitch": [0.96, 1.05] } }]
  }
}
```

- Stage and camera: each composition has a stage in its own units, which covers the viewport, centred. An item is placed at rest by its rectangle (`x`, `y`, `width`; a plate's height follows its asset, an actor stands on `bottom` with its `height`) and its `depth`. The camera pans by `x`, `y` (stage units at `focusDepth`) and dollies by `z`: an item at depth `d` is scaled by `d / (d - z)` around the stage centre and shifted by `pan * focusDepth / (d - z)`, times its `parallax`. Items draw far to near.
- Compositions: `desktop` and `portrait` are both required; `portrait` is used when the stage is at most `maxAspect` (default 0.8) wide per unit of height. `place` overrides an item's placement and layer keys per composition.
- Keys are eased (smoothstep) and held before the first and after the last. Layer keys move (`dx`, `dy`) and fade (`opacity`) a plate; camera keys are the shots.
- Cues: `mood` (a state of the avatar), `gesture` (one of its own gestures, or `wave`), `look` (`[x, y]` in -1..1, or `null` to follow its gaze again) and `line` (a ShowMD turn, by its scene folder name or turn id). Cues fire once per pass of a looping scene.
- Text: a scene holds no narration or captions; spoken lines stay in ShowMD, so translation stays in its locales.
- Reduced motion: by default the camera and layers hold the composition's `restAtMs`, fog stands still and dust, pointer sway and tilt are off (`motion.reduced` changes each part); avatars hold still but keep blinking and speaking (mouth and gaze), cues still set their states, and a `wave` gesture cue waves (smaller) only while its actor speaks a line, otherwise it is left out.

`validateScene(doc)` refuses unknown keys with their path and lists every reason: ids (unique among assets, and among layers, actors, fog, dust, cues and sound sources), relative paths, references, times within `durationMs` and keys in order, every depth beyond the nearest camera `z`, both compositions, a `safe` area inside its stage, cue values of the right form and the sound rules below. `migrateScene(doc)` reads a `robla-scene-v0` document as v1 (the same document without sound); `loadScene` and the editor apply it, and a save writes v1.

## Sound

The optional `sound` part: `clips` (files in `sounds/`, each with its length, hash, `origin` and a `note` for its credit and rights), `tracks` (a gain, `duck` under speech, `muted` in the editor) and `sources`, each on one track with one or more variant clips:

- Triggers: `start` plays from the scene's start or from `fromMs` (`loop` keeps it going, seamless across passes, with `fadeInMs` and `fadeOutMs` at its window's edges); `random` plays every `every: [min, max]` ms within `fromMs`..`toMs`, a seeded draw per scene, source and pass (the same plays on each run of a pass, never the same variant twice in a row; `vary` spreads gain and pitch); `at` plays at `times`; `gesture` sounds with its actor's greeting gesture: the hand going up and each turn of the wrist, louder for a longer stroke, read from what the avatar draws, so a gesture that is not played (reduced motion without a line) makes no sound.
- Place: `at: { x, y, depth }` (composition `place` overrides x and y), or `bind` to a layer or an actor; without either a source is heard in the middle at its own level. A placed source is panned by where the camera shows it, quieter beyond `range` (a depth difference) and duller with distance, and fades out off the stage.
- Ducking: tracks with `duck` go down to `duck.gain` while a line is spoken and come back after it.

The player (`sound` option of `createScenePlayer`, the `sound` attribute of `<robla-scene>`) makes nothing before `unlock()` (`unlockSound()` on the element), which a page calls from the visitor's click: no audio context and no clip request until then, nor while the sound is muted; `setMuted(false)` from the click that turns it on starts it, and each clip is fetched once. It honours the visitor's saved choice (`isSceneSoundOn` and `saveSceneSound`, the `robla.scene-sound.v1` key, `off` mutes), stops every voice on pause, seek and a hidden page, and works out what should sound from the scene's time on every frame, so a pause, seek or replay never leaves a second copy of a loop. `dispose()` closes its audio context. `createContext` takes an `OfflineAudioContext` to render the same graph without a sound device.

robla ships a small sound library in `assets/sounds/` (`library.json`, `CREDITS.md`): forest ambience, wind, birds, fern rustle and wing flaps, each synthesized by `scripts/scene-sounds.mjs` from a seed, with its recipe, hash, license and waveform outline (`peaks`, base64 bytes at `PEAKS_PER_SECOND`, written by `scripts/scene-sound-peaks.mjs` from the encoded file). Other providers (a generator, a processor, a larger library) hand a scene a file in `sounds/` registered as a clip with its `origin` (`generated`, `recorded`, `derived`) and `note`.

## Playing a scene

```js
import { createScenePlayer, loadScene } from 'robla/scene';

let { scene, base } = await loadScene('/scenes/clay-forest/scene.json');
let player = await createScenePlayer(canvas, scene, { base });   // null without WebGL2
player.onCue((cue) => console.log(cue.id));
player.seek(9000);   // the state at that time: camera, layers, moods, looks; no gesture or line replayed
player.pause();
```

- One context: plates, fog and dust are the compositor's own passes; actors are the engine's avatars hosted in the same context (`createSkeletalAvatar({ gl, mask })`), sharing one mask buffer, drawn at their place in the order. One frame loop, paused while the page is hidden.
- Loading: each plate loads the smallest variant that has a texel per device pixel at the camera's nearest point, and each avatar the atlas it needs at its size, both chosen once at load.
- Context loss: programs and textures are rebuilt from the decoded images when the context comes back; `onFail` is called when it does not within `lostTimeoutMs`.
- Depth of field: `player.setFocus({ depth, aperture })` focuses on a scene depth and opens the aperture (the blur radius, in stage units, of what lies far behind the focus, at most `MAX_BLUR`; 0 turns it off); the focus eases there in inverse depth, or jumps with reduced motion. Plates are blurred from their own mipmaps under a disc of taps, a hosted avatar as one image through an offscreen target, and dust motes grow softer; fog is not blurred. `player.pick(clientX, clientY)` names the plate (where it is not clear) or actor the last frame shows at a point, near to far, with its depth.
- Lines: with `voice: { recordings, project }` (recordings by turn id, as for `createNarratedTour`), a `line` cue plays the turn's clip and its actor's mouth follows the aligned words through the media clock and the avatar bridge of `robla/player`. Without it, line cues are skipped and the scene plays on. The clips of the scene's lines load after its first frame, each into a media element of its own, so a line starts without a request when its cue comes.

`<robla-scene src="scene.json" label-scene="...">` (in `robla/components`) shows the poster of the composition that fits, loads the stage's files once the poster is in, then shows the live stage after its first frame (`live`), and keeps the poster without WebGL2, when loading fails or after a lost context that does not return (`fallback`). It honours `prefers-reduced-motion`, and `still` forces reduced motion. `player` and `scene` give the loaded player and document; `voice` speaks its lines. `depth-of-field` turns depth of field on at `DEFAULT_APERTURE`, focused on the camera's focus depth, and `focusAt(clientX, clientY)` focuses on what the scene shows at a point. `sound` plays the scene's sound once `unlockSound()` is called from a click; `setSoundMuted(muted)` switches it.

## Editing a scene

`robla avatar-editor [<character folder>...] --scene <scene folder>` opens a scene folder (created when missing) beside the characters, or alone: avatars are optional; a folder that has a `scene.json` opens as a scene too. Its tab opens the Scene workspace: the stage (the player above, with the safe area and the selection outlined; drag moves, the wheel scales), the scene layers, the inspector (fields for the composition in front, keys at the playhead, the folder checks), the assets (uploads, registration, avatars to add) and the timeline (camera and layer keys, cues, the rest frame). Edits change the page's copy and show at once; Save writes `scene.json` through the `scene.*` commands, which are also the agent tools `robla_scene_*`. Adding an actor copies the packed avatar (`avatar.json`, atlases, overrides) into `avatars/<id>/`, so the folder plays on any static server.

`scene.asset.add` registers a plate with its smaller copies in `layers/` (`variants`, each checked for the plate's proportions). `scene.poster.save` writes a composition's poster (`posters/<composition>.webp`, a WebP) and names it in `fallback.posters`. The scene's inspector sets the pointer sway and an optional tilt sway; the atmosphere group adds fog sheets and dust. `scene.sound.add` adds a library sound (`scene.sounds` lists them) as a new source with its clips copied into `sounds/` and its track; the timeline shows a row per sound source (named by its track) with its window or times, the stage a marker per placed source (drag moves it), the inspector's sound lanes (shown for a selected sound, track or cue) draw each source's plays of the first pass with their clips' waveforms below the line and gesture cues, fit their width and zoom around the playhead, and choosing a play selects it and moves the playhead there, and the inspector sets a source's track, clips, trigger, gain, range, loop, fades, timing and place, and a track's gain, ducking and mute. The stage's Sound button keeps the visitor's choice.

## In a tour

`@scene <path to scene.json>` in a locale's `show.md` names the tour's stage (see [showmd-v1.md](showmd-v1.md)). The compiler writes `scene: { src, sha256 }` into the compiled project and refuses a missing or invalid scene, a `line` cue whose turn is not in the tour or is spoken by another persona, a speaking actor that is not a `@cast` member, and an actor whose local `@cast` avatar is another avatar or build.

## File checks

`checkSceneFolder(folder)` in `robla/production` (used by `robla check` for the tours' scenes) checks the document against its files. Findings are `hard` (it does not play as written), `gate` (it may not be accepted as it is) or `advisory`:

- hard: a missing file (a sound clip's too), an image size other than the document's, a variant that changes the proportions, an avatar of another id, a `mood` or `gesture` cue its avatar does not have;
- gate: a placeholder asset or sound clip, an asset, sound clip or avatar without its hash or changed since it was placed, an actor's bottom line showing at rest (not covered by a nearer layer's rectangle or the stage edge; `uncut` names actors known to have no bottom cut), a crossing layer that never passes over its actor;
- advisory: a missing poster, a composition whose files at its reference viewport (1440x900 at 2x, 390x844 at 3x) exceed 6 MB or 3 MB.
