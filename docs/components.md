# Web Components (`robla/components`)

Robla's browser UI is a set of [Symbiote.js](https://github.com/symbiotejs/symbiote.js) web components: `<robla-player>`, `<robla-captions>`, `<robla-avatar>` and `<robla-logo>`. They wrap the dependency-free engine (`robla/player`, `robla/player/recording`, `robla/avatar`, `robla/logo`), which stays available for headless and custom use.

`@symbiotejs/symbiote` is an optional peer dependency: install it to use the components.

```sh
npm install @symbiotejs/symbiote
```

```js
import 'robla/components'; // registers every component
import 'robla/components/robla-logo'; // or one component
```

A page that serves modules without a bundler maps the bare import:

```html
<script type="importmap">{"imports":{"@symbiotejs/symbiote":"/node_modules/@symbiotejs/symbiote/core/index.js"}}</script>
```

## Labels

The components hold no user-facing text. Every text is a `label-<key>` attribute, written by the page in its own language or applied from the shipped English set:

```js
import { ROBLA_LABELS_EN, applyLabels } from 'robla/components/labels';

applyLabels(document.querySelector('robla-player'), ROBLA_LABELS_EN);
```

Keys: `controls`, `play`, `pause`, `previous`, `next`, `details`, `position`, `speed`, `subtitles`, `cc`, `step` (the player), `logo` (the logo) and `avatar` (the avatar's accessible name, which has no shipped default). The inspector has its own set (see below).

## Linking

Components that follow a player share its state through the `ctx` attribute, so a page places them anywhere without wiring code:

```html
<robla-player ctx="tour" src="/tour/compiled.json"></robla-player>
<robla-captions ctx="tour"></robla-captions>
<robla-avatar ctx="tour" src="/avatar/avatar.json" gaze></robla-avatar>
```

A player without `ctx` names a context itself; the captions inside its panel join it.

## `<robla-player>`

A tour with its control panel (Shadow DOM).

- **The tour:** `src` (a compiled project URL) or the `project` property builds a player with the DOM presenter, which the component owns. The `player` property takes an engine player the page built (`createTourPlayer`, for example with a media clock), which the page keeps owning. `narrate(options)` plays a narrated tour (below).
- **Attributes:** `appearance` (`standard` | `lesson`: the lesson panel shows steps instead of the progress bar), `layout` (`fixed` at the bottom of the viewport | `inline` in the page flow), `hide` (space-separated controls: `previous`, `play`, `next`, `details`, `cc`, `progress`, `time`, `speed`, `subtitles`) and the labels.
- **Detail branches:** when the current scene has a `details.show.md` branch, the details button shows its `actionLabel` (or `label-details`) and enters it.
- **Events:** every engine event is dispatched as `robla-<type>` with the event's fields as `detail`: `robla-cue`, `robla-state`, `robla-time`, `robla-end`, `robla-branch-enter`, `robla-branch-return`, `robla-blocked`, `robla-error`. The CC toggle dispatches `robla-subtitles` with `{ on }`.
- **Properties:** `player` (the engine player), `tour` (the narrated tour, if any).
- **Skin:** inherited custom properties, set by page CSS on the element: `--robla-bg`, `--robla-fg`, `--robla-accent`, `--robla-muted`, `--robla-radius`, `--robla-glow`, `--robla-panel-border`, `--robla-panel-backdrop`, `--robla-panel-padding-block`, `--robla-panel-row-gap`, `--robla-button-border`, `--robla-step-bg`, `--robla-step-done`, `--robla-step-active-border`.
- **ShowMD target:** with `data-robla-panel-target="<id>"`, a scene addresses the panel as `<id>` (`<!-- @show tourPlayer -->`), and the visual presenter keeps gestures clear of it.

### Narrated tours

`narrate(options)` runs `createNarratedTour` (see [player.md](./player.md#narrated-tours--video-recording-robla-playerrecording)) and returns the tour. The player owns it: replacing it or removing the player destroys it. Defaults: the robot rests at the player (`anchor`), targets are `data-tour` names (`resolveTarget`), and a presented click clicks its target ([Clicks and Seeking](./player.md#clicks-and-seeking)). `record()` records the tour into a video (`recordNarratedTour`).

```js
import { loadRecordings } from 'robla/player/recording';

let tourPlayer = document.querySelector('robla-player');
await tourPlayer.narrate({
  project,
  recordings: await loadRecordings('/tour/audio/rev1/manifest.json'),
  anchor: document.querySelector('#dock'),
  avatarAdapter: document.querySelector('robla-avatar'),
});
```

Duet options (`robotPerforms`, `together`, `marks`, `wandInk`, ...) pass through.

## `<robla-captions>`

The subtitle line of the player it shares `ctx` with: the current turn's words, the spoken one in a `<mark>`. It hides while the player's subtitles are off. Style it with page CSS.

## `<robla-avatar>`

A living skeletal avatar (`createSkeletalAvatar`) on a WebGL2 canvas, sized by page CSS (2:3 by default).

- **Attributes:** `src` (`avatar.json`), `view` (the region shown: `x y width height` in the avatar's canvas units; default its whole canvas), `mood` (`idle`, `listening`, `speaking`, `happy`, `hint`, `wrong` or a state of the avatar's own `moods`, while no tour drives it), `overrides` (a `robla-avatar-overrides` file tuned on this avatar.json), `gaze` (follows the pointer, and the device's tilt at rest), `face` (height of the eyes as a share of the element, for a rig that gives no eyes), `still` (the avatar at rest, as with reduced motion), `fit` and `stand` (see Standing) and `label-avatar`.
- **Density:** the atlas variant is picked for the size the element shows the avatar at; `full-atlas` loads the densest (for a recording).
- **Framing:** the `framing` property, `(avatar, { width, height }) => view`, frames the avatar from the element's size instead of `view`, again on every resize; use `fitAvatarHead` there to fit the head into an area. `reframe()` frames it again when the framing depends on other elements.
- **Standing:** with the `stance` property (see `standAvatar` in [Avatars](avatars.md)) a partial-body avatar stands on the element's bottom edge at any proportions, as large as its head's reach allows, and the `placement` property (settings of `resolvePlacement`: fit, anchor, eye target, clearance, bottom offset, scale, zoom limit) presents it, with the `fit` attribute (`contain`, the default, or `crop`) over its fit; it is framed again on every resize and on a change of either. `stand` measures the stance from the loaded avatar (`measureStance`, standing on its lowest bottom cut) for a page that keeps none; it takes up to a couple of seconds of the main thread once per load. `framing` wins over a stance.
- **Following a tour:** with a `ctx` shared with a `<robla-player>`, or its `player` property set to an engine player, it speaks the tour's lines (lip-sync from `player.speech()`), takes its moods, and turns to each gesture's target.
- **Performing a narrated tour:** the element is an `avatarAdapter` itself (`setState`, `setSpeechClock`, `onCue`, `onCueEnd`, `playGesture`). Once a tour performs with it, it no longer follows a player.
- **Own gestures:** `playGesture(name)` plays one of the avatar's own gestures (`gestures.custom`) and returns its length in ms; an unknown name, or an avatar not loaded yet, plays nothing and returns 0. `wave()` raises and waves the hand of the spoken greeting without speech, for the greeting's `holdMs`; it returns 0 when the rig has no `arm.r` or the avatar is not loaded.
- **Overrides:** physics chain constants, inner parallax gain, runtime effect parameters and mood values within the bounds of `robla/avatar` (`describeOverrides`), pinned to the avatar by its `id` and the SHA-256 of its avatar.json. `applyOverrides(overrides)` tunes the avatar live and returns `{ valid, errors }`; `null` returns to the packed avatar. Overrides for another hash or out of bounds are refused and change nothing. The `overrides` attribute dispatches `robla-overrides` with that result.
- **Dancing:** `setMusicClock(clock)` gives it the beats of a track (see [Music](avatars.md#music)), whether a tour drives its speech or a player.
- **Coordinates:** `eyes()` is the point between its eyes in the viewport and `eyeLevel()` its height, where the avatar is drawn now (with the view, the letterboxing and a partial-body figure lowered onto the bottom edge); `aim(point)` gives the `lookAt` coordinates that turn it to a point of the viewport. The pointer gaze, a cue's target and a cast's gaze go through them.
- **Properties and events:** `adapter` (the skeletal avatar: `lookAt`, `aimAt`, `eyes`, `toClient`, `setParameter`, `setView`, `applyOverrides`, `setHiddenLayers`, `states()`, ...), `avatar` (the packed avatar as loaded), `avatarSha256`, `atlas` (the loaded atlas image) and `hiddenLayers` (layer ids left out of the drawing). Once drawn it has the `ready` attribute and dispatches `robla-ready`.

## `<robla-avatar-inspector>`

A panel that tunes a loaded `<robla-avatar>` with overrides: physics chains, inner parallax, runtime effect parameters and moods, each a slider within the engine's bounds. It is the configuration editor of a finished avatar: it needs only the avatar in the page, never a server or the production tools. It builds on [symbiote-ui](https://github.com/rnd-pro/symbiote-ui) controls, a dependency of robla pinned to a Git commit, so it has its own entry and is not registered by `robla/components`:

```js
import 'robla/components/robla-avatar-inspector';
import { applyTheme, DEFAULT_PROVIDER_THEME } from 'symbiote-ui/themes/Theme.js';

applyTheme(panel, DEFAULT_PROVIDER_THEME); // the --sn-* tokens of its controls, on the panel or the page
inspector.attach(document.querySelector('robla-avatar'), overrides); // overrides: optional, null for none
```

- **Labels:** `ROBLA_INSPECTOR_LABELS_EN` (`physics`, `parallax`, `effects`, `moods`, `gestures`, `no-physics`, `no-parallax`, `no-effects`, `export`, `save`, `reset`, `added`, `none-added`, `not-loaded`).
- **Use:** one collapsed group per chain, parallax entry or effect, with a thumbnail of the layer it tunes cut from the avatar's atlas and a mark when changed; each change applies at once; `overrides` holds the current overrides, and Export downloads them as `overrides.json` for the avatar's folder (`out/overrides.json` next to its avatar.json).
## `<robla-placement-editor>`

Edits how a standing avatar is presented (see Placement profiles in [Avatars](avatars.md)), with its own entry (`robla/components/robla-placement-editor`, symbiote-ui controls). `attach(target)` takes a loaded `<robla-avatar>` with a `stance`.

- **Controls:** the profile (`profile` attribute: `catalog`, `card`, `tour-desktop`, `tour-mobile`), the horizontal fit, the vertical anchor, sliders for the eye target, head clearance, bottom offset, scale, zoom limit, and the minimum scale and allowed eye deviation of `adaptive`, within `PLACEMENT_TUNING`, and head clipping protection on or off.
- **Preview:** the avatar on a chosen screen size (`frames`, `[{ width, height }]` in CSS px) through the page's layout for the profile: the `layoutFor(profile, { width, height }, avatar)` property returns the free region, the line and the UI around it (`top`, `panel`, `bottom`, `right`, `rise`, `floor`, `centre`, `align`, `maxScale`); by default the whole box is free. A second preview compares another anchor on the same inputs. Each marks the UI around the free region, the eye target, the eyes and the head clearance, and reads out the target, the eye height reached (shares of the free region), the size against the `head-top` size, how far the head passes the clearance (screen px), the constraints and the reason of a fallback to `head-top`.
- **Saving:** edits are the avatar's overrides (`{ profiles: { [profile]: settings } }`); Reset drops the profile's, Save keeps them in local storage under `storage-key` by `avatar-key` (or the avatar's id). Events: `robla-placement-change` (`detail: { key, profile, overrides, settings }`) on attach and after each edit, `robla-placement-save` (`detail: { key, overrides }`).
- **Labels:** `ROBLA_PLACEMENT_LABELS_EN`.
- **Events and methods:** `robla-overrides-change` (`detail: { overrides }`) after each change, so a page may check them and show the result with `showCheck({ errors, added })`. With `savable` set it shows Save and dispatches `robla-overrides-save`.

## `<robla-logo>`

The dynamic robla logo with its intro.

- **Attributes:** `mode` (`free` | `pair` | `one`), `tilt`, `jitter`, `air`, `gap` (see `ROBLA_LOGO_DEFAULTS`; a change redraws the current design), `no-intro` and `label-logo`.
- **Methods:** `next()` shows a new random design, `show(design)` a given one, each taking `{ intro }` to override `no-intro`; `design` is the one on show. A click to redraw belongs to the page, for example a button around the logo.

## Cast

`createCast` of `robla/components/cast` shares a narrated tour among several performers, each a `<robla-avatar>`.

```js
let cast = createCast({
  project,
  members: {
    host: { avatar: hostAvatar, place: stand, captions: hostCaption },
    crow: { avatar: crowAvatar, captions: crowCaption },
  },
});
let tour = createNarratedTour({ project, anchor, ...cast.tourOptions });
cast.attach(tour);
```

On pause the cast returns to idle and gives each performer a null speech clock.
The player keeps the current word for captions and resumes from the same position.
Continue drawing the avatars while the tour is paused.

The names are the `persona`s of the scenes; the lead is the one in the project's [`@cast`](showmd-v1.md#showmd-shared-settings-and-a-track), or `lead`. `place` is where a performer stands, when its element covers more than that. A line shows in its performer's `captions` box as a `.caption-line` of `.caption-word` spans, the current one with `data-current`; the robot's lines show in its speech cloud. `cast.setSubtitles(on)` switches both. As a line starts, the members who say it play its scene's `gesture`, those whose avatar has it.
