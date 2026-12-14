# Browser Player & Media Runtime

`robla` plays compiled ShowMD v1 tours in the browser, synchronizes gestures to recorded or synthesized speech, and records or exports video.

## Core Player (`robla/player`)

The control panel is the `<robla-player>` web component ([components.md](./components.md)):

```html
<robla-player src="/tour/compiled.json"></robla-player>
```

Underneath, the engine is a headless player that a page can drive itself or hand to the component:

```js
import { createTourPlayer, createDomPresenter } from 'robla/player';

const project = await (await fetch('/tour/compiled.json')).json();
const player = createTourPlayer({
  project,
  presenter: createDomPresenter(),
  onEvent: (type, detail) => {},
});
document.querySelector('robla-player').player = player;
```

- **Timing modes:** By default, turns use the compiler's word-timing estimate so cue order matches `robla check`.
- **Recorded audio:** Pass `timings` (from `timingFromAlignedSequence`) and a `createMediaClock` with one clip URL per turn to follow the real audio clock.
- **Browser TTS:** Pass `createSpeechClock({ timeline: buildTimeline(project) })` as `clock` to speak each turn with `speechSynthesis` and use word `boundary` events for timing.
- **Limits:** Seeking restarts the turn it lands in; playback rate changes apply from the next turn.
- **Detail branches (`details.show.md`):** When a scene has a branch, `<robla-player>` shows its `actionLabel`. Selecting it calls `player.enterBranch(branchId)`, plays the branch once, and pauses at the start of the next main scene (or stays at the end if the parent was the final scene). Pass per-branch clocks in `branchClocks` keyed by branch ID.
- **Speech clock:** `player.speech()` gives the line being spoken (turn, words, position), which drives an avatar's lip-sync (`setSpeechClock`).
- **Lead-in timing:** Cues start `leadMs` before their anchor word so gestures are under way when the word is spoken; a turn's setup cue delays its narration by `turn.leadInMs`. `createDomPresenter` draws focus frames and scrolls; navigation, clicks, and selections are delivered to `onEvent`.

## Narrated Tours & Video Recording (`robla/player/recording`)

`robla/player/recording` plays a recorded tour with the robot presenter: cues, captions, and mouth movement follow the narration audio clock, and gesture sounds are synthesized as the presenter acts. Do not record visuals first and add audio afterwards — mouth and sound sync require the live audio clock.

```js
import { createNarratedTour, loadRecordings, recordNarratedTour } from 'robla/player/recording';

const tour = createNarratedTour({
  project,
  recordings: await loadRecordings('/tour/audio/rev1/manifest.json'),
  anchor: document.querySelector('#dock'),
});
const video = await recordNarratedTour(tour);
```

`<robla-player>` runs the same with its panel: `narrate(options)` and `record()` ([components.md](./components.md#narrated-tours)).

- `loadRecordings(manifestUrl)` reads a narration release: `{ [turnId]: { url, alignment } }` from its manifest's clips.
- Word times are matched back to the authored text so captions never show recognizer spellings. Recordings matching under 80% of authored words are rejected.
- `recordNarratedTour(tour)` captures the current tab with tab audio and returns a `Blob`.
- **Limits:** `wait:yes` does not pause recorded narration, and `@go` navigation is left to the host. See [`examples/narrated-tour`](../examples/narrated-tour/README.md).

### Robot + Avatar Duet Mode

Pass an `avatarAdapter` (a `<robla-avatar>`, `createSkeletalAvatar` or any `{ setState, setSpeechClock, onCue, onCueEnd, playGesture? }` object) to have an avatar perform the tour:

- **Solo avatar:** The robot's arm becomes a free wand, and the avatar receives the speech clock, state (`speaking` / `idle`), and cues (`scroll`, `focus`, `click`, `select`, `marker`), followed by `onCueEnd`. As a line of its own starts, it plays the scene's `gesture` with `playGesture(name)`. The host page owns the avatar, renders captions from `tour.player.subtitle()`, and disposes the avatar.
- **Alternating or duet (`robotPerforms`, `together`):** `robotPerforms: (turnId) => boolean` alternates performers and notifies `onPerformer`. With `together: true`, both stay on stage: the active performer draws on the top layer while the waiting robot rests at its dock (counting wait time on its face, or showing a play icon when paused).
- **Repeated focus:** A focus frame on a target that the gesture before it framed, marked or selected is skipped: the viewer is already looking there. After a seek it is drawn as usual, so every line can name its own target.
- **Scrolling:** The robot's hand pushes the page to a target, so the page moves as far as the hand does. A way longer than 1.5 heights of the scrolled box takes one flick: the hand lets go at full speed and the page glides to the target and stops softly.
- **Marks & wand color:** `wandInk` sets the wand's ink color. `marks: 'turn'` (default with `together`) fades earlier turns' marks at the next turn's first non-scroll gesture via `fadeAccumulatedAnnotations({ durationMs })` (default `PRESENTER_MARK_FADE_MS = 400`); `marks: 'keep'` retains them until scroll.
- **Live + pre-recorded mix:** A recording with `live: true` (or `live: { voice }`) is spoken via `speechSynthesis` during playback using `alignment` for timing, falling back to `url` when browser speech is unavailable or during tab capture.
- **Gestures:** a hand performs one gesture at a time. Where two overlap, the earlier is cut short (down to 800 ms) and the next starts when it ends; `robla check` reports only a gesture that could not start within its line. A tour on a track (see [show.md](showmd-v1.md#showmd-shared-settings-and-a-track)) never delays its narration and needs no `recordings`: `createNarratedTour({ project, anchor })` plays the track whole.
- **Dialog scenes:** Set `setupWait: none` in frontmatter to run a scene's first command with its first word, and `persona` to name its performer. `robla check` looks for overlapping gestures per performer, or, with a [`@cast`](showmd-v1.md#showmd-shared-settings-and-a-track), per hand: the robot's and the one wand of its members. See [`examples/dialog-tour`](../examples/dialog-tour/README.md).

## Presenter Visuals (`robla/player/visual`)

`robla/player/visual` exports the presenter cursor overlay, kinematics, marker geometry, robot rig, hose arms, and Web Audio soundscape (`createShowSoundscape`). On-screen gesture sizes (focus ants, drag handles, marker strokes, symbols) scale uniformly with viewport width via `gestureScale(viewport)`.

The robot rig flies a presenter character: a look (body parts, face plates, mouth, arm style and claw, radius) and a motion profile (springs, reach, roll, hover, blink) over the same flight, perching, arms, speech and gestures. The Robla Robot (`robla-robot`) is the default; the Scout Robla Robot (`scout-robla-robot`) is a compact, quicker variant with an LED face, spinning fans and three-prong grabbers; the Lumen Jellyfish (`lumen-jellyfish`) pulses and drifts and reaches with tentacles; the Origami Crane (`origami-crane`) glides on beating paper wings and holds things with paper clips on threads. Each keeps the whole gesture set: two arms that grip and draw, face plates with gaze and blink, a mouth, word beads, the speech cloud, the pause and waiting faces, and reduced motion. The rig option `character` takes a known id from `PRESENTER_CHARACTERS` or a definition, which `presenterCharacterProblems` checks. A character that is not a plain circle declares its placement in `geometry`: a collision radius for perching, its drawn extent (at most 1.5 times the reference 30 px radius a side) that the edge clamps keep on screen at the body's scale and the speech cloud keeps off, the point its eyes look from and the point its speech leaves. Its arms can bring their own claw, hose width and stripes (`hoseDash`), and colours (`hoseStyle`: `--robla-ink` for the hose and claw, `--robla-paper` for their outline).

## Lessons & Voice (`robla/lesson`, `robla/voice`)

- `robla/lesson` runs interactive lessons: `parseShowMd`, `parseCourseGraph`, `resolveSemanticTarget`, `createStrokeEngine`, and `createShowMdRuntime` (which re-exports `robla/voice`).
- `robla/voice` provides `createSpeechEngine` (browser TTS with word timing and aligned audio), `prepareSpeech`, `createVoiceListener`, `matchVoiceIntent`, and `matchAnswer`.

## Clicks and Seeking

A presented click dispatches a cancelable `robla-do` event on its control and, unless the page cancels it, clicks the control. The tour remembers what it pressed: seeking back, replaying or reaching the click's `until:<scene id>` dispatches `robla-undo` on the control, and seeking forward does the clicks it skipped. Clicks of a detail branch are undone when it ends. A page therefore handles `robla-undo` on every control a tour clicks, and takes `robla-do` over where a second click would not set the same state, as on a toggle or a link. With `onClick` the page takes the clicks itself: it is called as each press lands, and nothing is undone or redone.

```js
toggle.addEventListener('robla-do', (event) => {
  event.preventDefault();
  setOn(true);
});
toggle.addEventListener('robla-undo', () => setOn(false));
```
