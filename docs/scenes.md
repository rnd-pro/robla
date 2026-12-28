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
- Keys are eased (smoothstep) and held before the first and after the last. Camera keys define shots. Actor and plate keys control motion.
- `cameraAt(camera, timeMs)` from `robla/scene` returns the camera, optional optical `shotDepth` and latest `cutAtMs`. When smoothing corrections to a speech clock, reset camera smoothing when this marker changes, including on backward seeks. Keep the prop clock running through the cut.
- To hide the cut sides of a stationary plate, choose **Protect frame edge** in the layer inspector. For example, `"frameEdges": { "left": 0.04, "right": 0.04, "bottom": 0, "pivotY": 0.64 }` keeps the outer 4% on each side and the bottom edge outside the visible frame. Each selected margin is a fraction in [0, 0.5). Zero protects the image boundary. Clear a field to release one edge. Clear all edges to use motion keys, swing, travel or wind sway.
- Robla uses one uniform scale for the whole camera path in the current viewport. It includes parallax, pan, dolly, pointer and tilt ranges, plus two stage units of bleed. Scaling keeps the horizontal centre and the height given by `pivotY` (default 0.5) fixed. If the pivot is in a protected margin, the plate shifts vertically to cover it. Put the pivot on the contact line of a shelf or desk. Check the result with **Rehearse edges** and inspect foreground joins even when there is an opaque backdrop. This setting covers rectangular bounds and the specified margins. It cannot fill holes in the artwork.
- Cues: `mood` (a state of the avatar), `gesture` (one of its own gestures, or `wave`), `look` (`[x, y]` in -1..1, or `null` to follow its gaze again) and `line` (a ShowMD turn, by its scene folder name or turn id). Cues fire once per pass of a looping scene.
- Text: a scene document holds no narration or captions; spoken lines stay in ShowMD (or are supplied at play time, see Runtime lines), so translation stays in its locales.
- To let actors follow the pointer over controls, put `data-robla-stage` on the common container of the canvas and its controls. For a full-window tour use `<html data-robla-stage>`. Only the canvas steers the camera and picks focus. Scripted looks still take precedence. Leaving the container or switching windows releases the gaze. Without a container, the canvas is the boundary.
- Reduced motion: by default the camera and layers hold the composition's `restAtMs` (so a layer's wind sway is held at that time), fog stands still (its sway too), and dust and particles are off, pointer sway and tilt are off, and lightning does not flash (`motion.reduced` changes each part: `particles` and `dust` take `still` to hold them at the rest time instead); the grade is not a motion and stays. Avatars hold still but keep blinking and speaking (mouth and gaze), cues still set their states, and a `wave` gesture cue waves (smaller) only while its actor speaks a line, otherwise it is left out.

`validateScene(doc)` refuses unknown keys with their path and lists every reason: ids (unique among assets, and among layers, actors, fog, dust, cues and sound sources), relative paths, references, times within `durationMs` and keys in order, every depth beyond the nearest camera `z`, both compositions, a `safe` area inside its stage, cue values of the right form and the sound rules below. `migrateScene(doc)` reads a `robla-scene-v0` document as v1 (the same document without sound); `loadScene` and the editor apply it, and a save writes v1.

Actor keys use `atMs` and optional stage offsets `dx`, `dy`. Layer keys also support `opacity`, positive `scaleY` (default 1) and `rotation` in radians, added to wind swing about the same pivot. Composition placement keys replace the item’s keys. Reduced motion samples both at the rest frame.

## Effects

**Crystal glass** is a layer effect. Select a glass plate in the inspector and choose **Add crystal glow**. For example, `"crystal": { "center": [0.5, 0.5], "radius": 0.18, "intensity": 0.9, "peakMs": 6000, "phase": 90 }` places the glow at the middle of the plate. Both coordinates range from 0 to 1 from the top left. Radius is a fraction of the plate height, above 0 and at most 1. Intensity runs from 0 to 1. The reveal reaches full strength within 950 ms of the peak, with a smooth 4100 ms ramp on either side. The peak must fall within the scene. Optional lunar phase runs from 0° at new moon through 180° at full moon to 360°. Omit it for illuminated mist alone. During playback fine motion continues at rest, like candlelight, and stops with reduced motion.

The `atmosphere` part adds weather and light to the stage: falling particles, wind, lightning and a colour grade. Each effect is generic, named in the document and not tied to any source of data. Share values are 0..1, and every effect is a pure function of the document and the scene time, so scrubbing matches playing.

```jsonc
"atmosphere": {
  "particles": [{ "id": "rain", "kind": "streaks", "depth": 4, "count": 400, "length": [24, 48], "thickness": [1.5, 2.5],
                  "speed": [1.2, 1.6], "colour": [0.8, 0.86, 0.95], "opacity": 0.5, "angle": 0.12, "intensity": 1, "seed": 7 }],
  "wind": { "strength": 0.5, "direction": 0 },
  "lightning": { "intervalMs": [4000, 9000], "intensity": 1, "durationMs": 180, "seed": 3 },
  "grade": { "tint": [0.62, 0.7, 0.9], "strength": 0.6 }
}
```

- Particles: a list of emitters, each `kind: "streaks"` (the only kind). `depth` places the field like any item (the camera scales it and shifts it by depth); `count` is 1..600 per emitter, and all emitters together stay within 1500 (`MAX_PARTICLES`). `length` and `thickness` are `[min, max]` pairs in stage units (length at most 200, thickness at most 20); `speed` is `[min, max]` in stage heights per second (at most 3). `colour` is RGB in 0..1; `opacity` is 0..1 (default 1); `angle` is a streak tilt of -0.6..0.6 radians (default 0); `seed` is an integer in 0..2^31 (default 0). `intensity` (0..1, default 1) draws `floor(count × intensity)` particles. In a looping scene a particle's speed is rounded so that it falls a whole number of fields in one pass, so the loop stays seamless.
- Presets (editor only, in its Add menu): `rain` is 400 particles, length 24–48, thickness 1.5–2.5, speed 1.2–1.6, angle 0.12, opacity 0.5, colour `[0.8, 0.86, 0.95]`; `hail` is 160 particles, length 8–14, thickness 5–8, speed 2–2.6, angle 0.05, opacity 0.7, colour `[0.9, 0.92, 0.96]`. The engine reads only the document, so a preset is a starting value, not a rule.
- Wind: `strength` 0..1 (default 0) and `direction` 0..360 degrees (default 0). Its push is `strength × cos(direction)`: 0 pushes right, 180 pushes left, and 90 or 270 give no push. The streaks tilt by 0.3 of the push on top of their own `angle`, clamped to ±0.6 radians. The wind sways what it moves (see `windSway`), and a scene without `wind` has no sway.
- `windSway` on a layer (stage units, 0..60) and on a fog sheet (`windSway`, 0..0.2) moves it sideways by `amount × push × sin(2π·t / period + phase)`. The phase is set by the item's id, so layers sway out of step. The period is 7000 ms, or, in a loop, the whole number of 7000 ms periods nearest to the loop length (at least one), so the sway is continuous across the seam. A cloud is an ordinary layer (a plate, placed and keyed like any other) with `windSway`; there is no separate cloud object.
- Lightning: `intervalMs` is `[min, max]` between strikes (4000..30000 ms, min first; strike 0 comes after the first interval). A strike flashes when its hash for `seed` is below `intensity` (0..1, default 0: the strikes come and never flash), so intensity sets how many of the strikes flash and not their timing. A flash lasts `durationMs` (100..400, default 180) and adds white with a peak alpha of 0.35 that falls off with the square of the time left in the flash. A strike that would not end before the pass does is left out.
- Grade: `tint` is an RGB colour and `strength` 0..1 (default 0, which turns it off). The stage is multiplied by the tint, mixed in by `strength`. The engine has no time-of-day logic: a scene that wants day or night sets its own tint and strength.
- SVG plates: an `.svg` asset is drawn at the device width of the layers that use it, capped by the texture size, with its proportions kept, so it stays sharp at the size it is shown. It is rasterised when the scene loads and when its document changes. When the canvas grows and a plate would be drawn wider than its raster, the plate is rasterised again at that width once the canvas size has been unchanged for about 200 ms, and the new raster replaces the old one without moving the scene time or the playing state. A shrinking canvas keeps the larger raster, and only an SVG plate is redrawn; a raster plate keeps its own pixels.
- Intensity 0..1 applies to particles (how many are drawn), lightning (how many strikes flash) and, through `strength`, to wind and grade. Everything else in an effect is fixed by the document.
- Reduced motion: particles and dust are off by default (`motion.reduced.particles` takes `still` to hold them at the rest time instead), lightning never flashes, the camera and layers hold their rest frame (so their sway is held there too), and fog stands still. The grade is not motion and stays on.
- Editing: the Scene workspace of the avatar editor shows the effects in the inspector's atmosphere group (fields for each emitter, the wind, lightning and grade, and the sway of a layer or fog sheet), with the presets in the Add menu. Each field is checked before it is kept: a value out of range is refused with its path and the document stays as it was.

## Sound

The optional `sound` part: `clips` (files in `sounds/`, each with its length, hash, `origin` and a `note` for its credit and rights), `tracks` (a gain, `duck` under speech, `muted` in the editor) and `sources`, each on one track with one or more variant clips:

- Triggers: `start` plays from the scene's start or from `fromMs` (`loop` keeps it going, seamless across passes, with `fadeInMs` and `fadeOutMs` at its window's edges); `random` plays every `every: [min, max]` ms within `fromMs`..`toMs`, a seeded draw per scene, source and pass (the same plays on each run of a pass, never the same variant twice in a row; `vary` spreads gain and pitch); `at` plays at `times`; `gesture` sounds with its actor's greeting gesture: the hand going up and each turn of the wrist, louder for a longer stroke, read from what the avatar draws, so a gesture that is not played (reduced motion without a line) makes no sound.
- Place: `at: { x, y, depth }` (composition `place` overrides x and y), or `bind` to a layer or an actor; without either a source is heard in the middle at its own level. A placed source is panned by where the camera shows it, quieter beyond `range` (a depth difference) and duller with distance, and fades out off the stage.
- Gain by parameter: a looping source may name `gainParameter` (a declared parameter; in the editor, unticking Loop or changing the trigger removes it). Its loop gain is the authored `gain` (default 1) times the parameter's normalised value (0..1), each frame, and it does not rewrite the authored gain. Naming it on a source that does not loop, or naming an undeclared parameter, is refused with its path.
- Ducking: tracks with `duck` go down to the track’s `duckGain` (0–1, defaults to `duck.gain`) while a line is spoken and come back after it.

The player (`sound` option of `createScenePlayer`, the `sound` attribute of `<robla-scene>`) makes nothing before `unlock()` (`unlockSound()` on the element), which a page calls from the visitor's click: no audio context and no clip request until then, nor while the sound is muted; `setMuted(false)` from the click that turns it on starts it, and each clip is fetched once. It honours the visitor's saved choice (`isSceneSoundOn` and `saveSceneSound`, the `robla.scene-sound.v1` key, `off` mutes), stops every voice on pause, seek and a hidden page, and works out what should sound from the scene's time on every frame, so a pause, seek or replay never leaves a second copy of a loop. `dispose()` closes its audio context. `createContext` takes an `OfflineAudioContext` to render the same graph without a sound device.

robla ships a small sound library in `assets/sounds/` (`library.json`, `CREDITS.md`): forest ambience, wind, birds, fern rustle and wing flaps, each synthesized by `scripts/scene-sounds.mjs` from a seed, with its recipe, hash, license and waveform outline (`peaks`, base64 bytes at `PEAKS_PER_SECOND`, written by `scripts/scene-sound-peaks.mjs` from the encoded file). Other providers (a generator, a processor, a larger library) hand a scene a file in `sounds/` registered as a clip with its `origin` (`generated`, `recorded`, `derived`) and `note`.

## Run-time parameters

A scene may declare up to 24 named parameters that the page sets while it plays, so one authored scene can show data known only when the visitor opens it:

```json
{
  "parameters": [
    { "id": "rain", "min": 0, "max": 1, "default": 0.1, "easeMs": 800 }
  ],
  "atmosphere": {
    "particles": [{ "id": "drops", "kind": "streaks", "depth": 1, "count": 300, "length": [8, 20], "thickness": [0.5, 1.2], "speed": [0.6, 1.1], "colour": [0.8, 0.9, 1], "bind": { "intensity": "rain" } }],
    "grade": { "tint": [0.7, 0.8, 0.9], "strength": 0.2, "bind": { "strength": "rain" } }
  }
}
```

- `id` matches `[a-z0-9-]+` and is unique; `min < max`; `default` is in `min..max`; `easeMs` (default 800) is the time constant of a change.
- A bound field takes its value from the parameter and replaces its authored value; with no page values the defaults play. The bound value is the normalised parameter, `(v − min) / (max − min)` clamped to 0..1.
- Targets: `particles.intensity`, `wind.strength`, `grade.strength`, `lightning.intensity`, the `opacity` of a layer (`layers[].bind`), the `intensity` of a fog sheet and the loop gain of a sound source (`gainParameter`, see Sound) (`atmosphere.fog[].bind`: the sheet's alpha is multiplied by the normalised value, and a fog without a bind draws as before). A bind key that the target does not take, or a parameter that is not declared, is refused with its path. The eased value is written into the player's copy only; an authored `intensity` on fog is refused as an unknown key.
- Page: `player.setParameters({ rain: 0.6 })` or `<robla-scene>.parameters = { rain: 0.6 }` (before or after `src`; the setter returns nothing) and `player.setParameters` returns `{ applied, clamped, unknown, rejected }`: out-of-range values are clamped, unknown ids are listed and the others still apply, a non-finite value is rejected. `player.parameterValues()` gives the values set. A change eases while the scene draws, so it holds while paused and waits while the page is hidden; reduced motion jumps. In the editor the inspector of a scene with parameters shows one range per parameter, and a reset action returns them to their defaults. The range is a preview: it sets the stage only, it never changes the document or makes it unsaved, and it works in a read-only folder. In the editor the Parameters group of the scene tree declares up to 8 parameters (id, min, max, default, ease in ms; 800 when empty), and each bound field's inspector shows a "follows" choice naming a declared parameter: layer opacity, travel `at`, wind strength, grade strength, lightning and particle intensity, fog intensity, and the `gainParameter` of a looping sound source. Renaming a parameter renames its declaration, its binds and its sound gains; removing one removes them. A bound field takes the parameter's normalised value, so its authored number has no effect.

### Travel

A layer may carry `travel`: a vertical or horizontal offset that moves its plate between two authored stage offsets, so scenery can be lowered and raised:

```json
{ "id": "sky", "travel": { "from": [0, -240], "to": [0, 0], "at": 0, "bind": { "at": "lift" } } }
```

- `from` and `to` are `[dx, dy]` in stage units; `at` (0..1, default 0) places the plate between them: `from + (to − from) × at`. `at` is a bound target (`travel.bind.at`), eased and clamped like the others.
- A composition may replace `from` or `to` only: `compositions.<name>.place.<layer>.travel`. Any other key, or a travel override on an actor, a sound source or a layer without `travel`, is refused with its path.
- Order of combination: the layer's keyed position and `windSway` first, then the travel offset, then the camera projection. Travel therefore moves with the camera, keys and parallax like any layer offset.
- Reduced motion applies through the same parameter rule: a bound `at` jumps to its goal. A static `at` is unchanged. A document without `travel` is unchanged.
- The editor adds and removes a layer's travel. Its from and to fields write the desktop travel, or, in the portrait composition, that composition's override. A sound bound to a layer stays at the layer's rest point: travel and swing do not move it, as keys do not.

### Swing

A layer may carry `swing`: a bounded turn about a pivot, driven by the scene's wind:

```json
{ "id": "sign", "swing": { "angle": 0.2, "pivot": [0.5, 0] } }
```

- `angle` is the largest turn in radians, 0 to 0.35. The turn is clockwise on screen, as CSS `rotate`.
- `pivot` is `[u, v]`, the share of the plate's unturned rectangle where it hangs, each -4 to 5 (defaults to `[0.5, 0]`: the top middle). Values from 0 to 1 lie on the plate; values outside it put the pivot off the plate, e.g. `[0.5, -1]` one plate height above it, for scenery hung on a rope. Its stage position is the layer's placed rectangle, so the pivot does not move while the layer swings.
- `angle` is the upper limit. The turn follows the wind (`atmosphere.wind`): its peak is `angle` times the wind's push, which is the strength times the cosine of the wind direction. With wind 0 the rotation is 0. Each layer swings out of step with the others.
- Reduced motion holds the layer at rest: rotation 0. A scene may opt in with `motion.reduced.layers: "live"`, and then the swing keeps moving under reduced motion.
- Order of combination: keys, travel and `windSway` place the layer first; the camera projects that rectangle; the turn then applies about the pivot in buffer pixels. Swing therefore keeps its pivot with the camera, keys, travel and parallax.
- Plates must have a clear margin. A turned rectangle is not anti-aliased at its edges, so keep a few transparent pixels around the artwork.
- A document without `swing` is unchanged.

### Placing page text on a layer

A page can place HTML text over a layer that moves or swings, without the engine drawing text. Two reads are offered by the player (`createScenePlayer`, also `element.player` on `<robla-scene>`):

- `player.layerPlace(id)` returns the layer's place in the last drawn frame, in CSS pixels of the canvas (origin top left), or `null` for an unknown id, before the first frame, or while the context is lost. Fields: `x`, `y` (the centre after the swing), `width`, `height` (the drawn size before the swing), `scale` (CSS pixels per stage unit at that layer), `rotation` (radians), `opacity`, `visible` (not clear, and its turned bounds meet the canvas; nearer layers covering it are not considered) and `composition`.
- `player.onDraw(listener)` calls `listener()` after each drawn frame, so the text is moved in step with the scene. It returns a function that stops it. Without a listener a frame does no extra work.

Place the text with a transform that is read in the same frame:

```js
let label = document.querySelector('#sign-label');
player.onDraw(() => {
  let at = player.layerPlace('sign');
  label.hidden = !at?.visible;
  if (at) label.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%) rotate(${at.rotation}rad)`;
});
```

```html
<span id="sign-label" hidden>Lamp sign</span>
```

Give the label `position: absolute` inside the canvas's box and `left: 0; top: 0`. Measured in the live check (see the task report), the label centre and the drawn layer centre agree within 2 CSS pixels in both compositions.

### Exchanging a plate

A layer's image can be exchanged for another image with an alpha channel of the same width and height. Its motion, its parameters and its bindings do not change, and no code changes.

## Run-time lines

The page can supply an ordered list of lines that the scene speaks with the browser voice, while it moves the actor's mouth, shows captions, and advances its camera and cues with the speech:

```js
let result = await player.speak({
  lines: [
    { id: 'intro', actor: 'host', atMs: 0, text: 'Welcome to the garden.', lang: 'en-GB' },
    { id: 'tip', actor: 'host', text: 'Water the beds in the morning.', cues: [{ at: { word: 2 }, kind: 'gesture', value: 'wave' }] },
  ],
});
// result: { status: 'speaking' | 'queued' } or { status: 'refused', errors: ['lines[1].actor: no actor "x" in the scene'] }
```

- A line: `id` (unique, `[a-z0-9-]+`), `actor` (a scene actor), `text` (non-empty, at most 600 characters), optional `atMs` (scene time; default: where the previous line's speech and pause end, and for the first line the scene time when the list is given; the times do not decrease), `lang`, `voice` (a browser voice name) and `pitch` (0.5 to 2). Pitch is a per-line hint for browser speech. Omitting it keeps the browser default. It leaves recordings and planned word times unchanged. `cues` are `mood`, `gesture` or `look` (`[x, y]` in −1..1), at `start` or `{ word: n }`.
- The list's clock is the scene clock: while it speaks, the camera keys, the layers and the document's cues follow the speech. A line ends when its speech ends. When the voice is slower than the line's estimate, the scene time holds at the estimate and the next line waits until the speech has ended. A line that starts before the previous line's estimated end (an explicit `atMs` earlier than that end) replaces it: its speech is cut, the new line is spoken from its first word, and the old one gets `cancel` (reason `replaced`). A line that starts at or after the previous line's estimated end waits for that speech to end, and then starts. If the speech ends before the line's `atMs`, the scene clock runs on in the gap: the cues and camera keys fire at their times, no line is spoken, and the mouths are closed. The first line of a list has no gap.
- When a run-time line ends, its actor goes back to `idle`, not to the scene's current mood as a compiled line does.
- For Argentinian Spanish, author the copy in voseo and give the lines `lang: 'es-AR'`. Import `prepareSceneSpeech` from `robla/scene` and call `scene.speak(await prepareSceneSpeech(script, { rioplatense: true }))`. Omit the option to leave the pronunciation unchanged. Only `es-AR` lines receive the Rioplatense adapter’s readings. Use the original script when switching the option off. The adapter does not translate copy or supply a voice. Prefer an installed regional voice for intonation.
- Per-line `dictionary` maps whole words to spoken forms. Author readings take precedence. The voice receives the spoken words, while captions, word events and cue indices follow the original text.
- Get the player's timed words with `player.planLines(script)`. Omit fixed starts for subsequent lines. Add only the intended breaths to the returned lengths when scoring camera keys, focus, gestures and props. Pass the complete list to `player.speak(script)` once. Speech drives the stage by default. Use `speechTiming: 'auto'` (the default) on `createScenePlayer` to choose by source. Check `player.speechTiming()` for the current mode.
- `sync` follows the narration clock directly. Recorded ShowMD lines use it automatically, including their cue offset and the current loop pass. Pausing suspends the clip. On completion or playback failure, the scene clock takes over. Forcing this mode with a browser voice also exposes that voice’s discrete word corrections.
- `async` starts moves at speech beats. Between beats each camera travel runs on frame time, even if word positions jump. A single rate-adjusted clock advances the whole mechanism, its contact sounds, placement, fog drift, dust and reveals. Author the last action key before the cut away. The cut waits for both its speech mark and motion time. A cut or a layout change resets the camera move only. A seek or a deliberate line jump resets both. Set `finishPush: true` for an accelerating final move and soft landing. When forced on recorded cues, the scene continues on its own timeline as the clips play.
- With no active narration, `player.speechTiming()` reports `timeline`. Set `followSpeech: false` to keep the scene on that timeline throughout. A background score or sound effect never selects the speech mode.
- Methods: `speak(script)`, `stopLines(reason)` (default `stopped`), `replay()` (the line in progress; after the list ended, its last line again from the current scene time; while the scene is paused the line is rewound and waits for `play()`), `setMuted(muted)` (the lines go on with no sound on their estimate), `onLine(listener)` (returns a stop function). `<robla-scene>` has `speak`, `stopLines`, `replay` and `setMuted`, and each event bubbles as `robla-line`.
- Events: `start` (`timing`: `voice` or `estimate`, and `text`), `word` (`index`, `text`), `end`, `cancel` (`reason`: `replaced`, `stopped`, `actor-removed`, `disposed`) and `no-voice` (`reason`: `timeout` when no voice starts within 2.5 s, `blocked` when the browser refuses speech, `muted`, or `unavailable` when there is no speech synthesis). A `no-voice` line plays on its estimate, so the captions and the mouth still move. `start.timing` is what the player expects when the line begins: `voice` means speech was requested. A `no-voice` event for the same line later does not change that start; the line continues on its estimate, and the `start` event is not sent again.
- Captions: the attribute `captions` on `<robla-scene>` shows the text of the line being spoken with its current word in a `span[current]`; style it with `--robla-caption-colour` and `--robla-caption-background`. The caption is not a live region, so the words are not read out one by one. Pages may draw their own captions from `robla-line` events instead.
- Pause holds the list on the same word, resume continues from it. A pause while the voice runs past the line's estimate resumes from the line's last word, which is spoken again; the speech does not restart from the line's first word. Without a word boundary inside a long number, the position of that word is an estimate. A hidden page holds the list; it resumes when the page is shown, only if the scene is playing. A scene that is not playing never speaks; `speak` and `replay` while hidden or paused wait for `play()`.
- Each way a list ends (its last line, `stopLines`, a new `speak`, removing its actor, dispose) leaves the scene at the list's last position, playing or paused as it was. A playing non-looping scene holds at its duration while a list runs and finishes after the list ends; a looping scene wraps.
- `player.seek()` does nothing while a runtime line list is active (it has started and not ended); stop or let the list end first.
- Replay restarts the line with one speech request. The scene sends speech through `src/scene/line-synth.js`: a request made right after a cancel (pause, stop, mute, hide or a replay) waits until the cancelled utterance has ended or 500 ms have passed, then 150 ms more, and only the latest such request is sent. Any cancel clears a waiting request, and disposing the player drops it, so no speech starts after a pause, mute, stop or `player.dispose()`. Removing `<robla-scene>` from the page disposes its player about 100 ms later: a line that is speaking goes on until then, and a waiting request can still start in that time and is then cut. A page that needs silence at once calls `stopLines()` before it removes the element. If the browser still refuses the restart, the line plays on its estimate with its captions, and `no-voice` says so. A voice that starts and never ends releases its line 15 s after the estimate has passed, while the clock does not move; the list then goes on with the next line, or ends after the last one. A very long unbroken number can take longer than that to speak.
- Jumps: a list that starts or replays on another scene time moves the scene clock there at once, like a seek. The scene's cues before that time are not fired again, the state of the actors and the layers is that of the new time, and no gesture is replayed. A start at the scene time it is already at is not a jump, so the cues between the last frame and that moment still run. A line that begins a list at an explicit `atMs` in a looping scene is taken within the pass the list starts in: `atMs: 1500` started at scene time 12000 of a 10000 ms loop is at 11500.
- Ambient time: particles, the wind sway of layers and fog, and the lightning keep their own clock, the ambient time. While a list runs, plays and is not paused, that clock goes on with the real time even when the scene time holds (a line waits, or a non-looping scene holds at its duration), so the motion does not stop during a pause in the speech. The offset stays when the list ends. A jump moves the offset back by the jump, so ambient time does not jump with the scene. A seek (`player.seek`) resets the offset to zero, so a scrubbed scene shows its authored motion at that time. The separate clock for keyed motion in asynchronous speech does not change this ambient offset. A looping scene wraps ambient time to its duration; a non-looping one does not clamp it for the particles and the sway, and the lightning is wrapped to the duration.
- `speak` stops a compiled `line` cue that is sounding. Dispose or a new scene that removes the actor cancels its line before the actor is disposed.

Limits of browser speech, which a page must design for:
- Speech needs a user gesture on most browsers. Call `speak` from the visitor's click; a call before the gesture gives `no-voice` with `blocked`.
- Voices load late. With no voice for `lang`, the browser speaks with its default voice; if speech does not start within 2.5 s, the line plays on its estimate and `no-voice` (`timeout`) says so.
- Browsers differ: some give word boundaries, others only the start and end. Without boundaries, words advance on the estimate from the first word.
- A live voice reports its position from word boundaries, and that position can lag the estimate. The scene time holds until the voice catches up and never goes back during a list, except on a replay or a new list: new shot marks wait with the voice, an active camera move can finish and the mouth follows the voice itself. A line that the browser does not start runs on its estimate after 2.5 s, as above.
- The shared `speechSynthesis` is cancelled only by this player, and only while it has an utterance.
- The engine does not record or pre-generate voices: the pre-generated voice phase is separate.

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
- The **Aperture** field in the camera inspector saves `camera.aperture` separately for each composition. The player and editor use it when the layout changes. The default is zero unless the host supplies `defaultAperture`. A camera key can set `shotDepth` to pull focus during a move or switch it at a cut without changing the pan reference `focusDepth`.
- Depth of field: `player.setFocus({ depth, aperture })` focuses on a scene depth and opens the aperture (the blur radius, in stage units, of what lies far behind the focus, at most `MAX_BLUR`; 0 turns it off); the focus eases there in inverse depth, or jumps with reduced motion. An explicit aperture overrides composition changes until `player.setFocus({ aperture: null })` restores the authored setting. Plates are blurred from their own mipmaps under a disc of taps, a hosted avatar as one image through an offscreen target, and dust motes grow softer; fog is not blurred. `player.pick(clientX, clientY)` names the plate (where it is not clear) or actor the last frame shows at a point, near to far, with its depth.
- Lines: with `voice: { recordings, project }` (recordings by turn id, as for `createNarratedTour`), a `line` cue plays the turn's clip and the stage and mouth follow the aligned words through the media clock and the avatar bridge of `robla/player`. Without it, line cues are skipped and the scene plays on. The clips of the scene's lines load after its first frame, each into a media element of its own, so a line starts without a request when its cue comes.

`<robla-scene src="scene.json" label-scene="...">` (in `robla/components`) shows the poster of the composition that fits, loads the stage's files once the poster is in, then shows the live stage after its first frame (`live`), and keeps the poster without WebGL2, when loading fails or after a lost context that does not return (`fallback`). It honours `prefers-reduced-motion`, and `still` forces reduced motion. `player` and `scene` give the loaded player and document; `voice` speaks its lines. `depth-of-field` uses the active camera aperture, falling back to `DEFAULT_APERTURE` when omitted, focused on the camera's focus depth, and `focusAt(clientX, clientY)` focuses on what the scene shows at a point. `sound` plays the scene's sound once `unlockSound()` is called from a click; `setSoundMuted(muted)` switches it.

### Viewer menu

Import `robla/components/robla-scene-menu` to register `<robla-scene-menu>`. Place it beside the stage inside a positioned parent. Its overlay leaves the stage size unchanged. The bottom tab is the default. Set `variant="side"` for a sliding right panel or `variant="fan"` for a radial menu. Switching the attribute leaves playback intact.

```js
import { sceneMenuLabels } from 'robla/components/robla-scene-menu';

let menu = document.querySelector('robla-scene-menu');
menu.addEventListener('robla-menu', (event) => {
  let { action, value } = event.detail;
  handleSceneAction(action, value);
});
menu.updateMenu({
  labels: sceneMenuLabels('es-AR'),
  running: false,
  playing: false,
  sound: true,
  language: 'auto',
  light: 'auto',
});
```

Implement `handleSceneAction` in the host and pass the full state to `updateMenu` on each change. The transport sends `play`, `pause`, `resume`, `replay` and `exit`. Keep `running` true during pause. Use `busy` during loading or return. Optional controls send `sound` (boolean), `language` (locale or `auto`), and `light` (`auto`, `dawn`, `day`, `dusk`, `night`). Omit unavailable controls. The label helper includes English, Argentinian Spanish and Russian. Supply a matching `labels.languages` dictionary for a smaller or different set of voices. One scene-specific picker can use `extra: { label, value, options }`, where `options` maps IDs to labels. Selecting an option sends `extra` with its ID.

The first level uses icons with accessible names. Click the grip, drag it, or call `openMenu(true)`. During playback the menu collapses and dims. Escape closes the current panel before exiting a show. Fullscreen targets the parent element when the browser supports it. A rejected request sends `fullscreen-denied`. For an embedded stage, call `setExpanded(active)` with the enclosing viewer’s state. The viewer then handles `full` with the requested boolean and reports changes through the same method. Pass `undefined` to restore native handling.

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
