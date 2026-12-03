/**
 * `robla/player`: a dependency-free tour player.
 *   createTourPlayer  headless transport, timing and cue dispatch
 *   createDomPresenter  focus frame and scroll on the page
 *   mountTourPanel    default control panel (Shadow DOM, CSS variables)
 */
export { buildTimeline, timeNarrationText, timingFromAlignedSequence } from './schedule.js';
export { createTourPlayer, browserDriver, PLAYBACK_RATES } from './player.js';
export { createMediaClock } from './clock.js';
export { createSpeechClock } from './speech.js';
export { createDomPresenter, defaultResolveTarget } from './presenter.js';
export { mountTourPanel } from './panel.js';
