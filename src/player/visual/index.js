/**
 * `robla/player/visual`: presenter visuals as plain DOM/SVG/Web Audio modules (no host runtime).
 *   createPresenterCursor       animated cursor, ink, markers and the claw
 *   ShowAttentionController     one presentation attention session over the cursor
 *   createTourPresenter         cue events -> attention modes (the tour player's presenter)
 *   contracts, kinematics, gesture-policy, marker-geometry, text-selection, soundscape*, media, audio,
 *   alignment, state, readiness, interaction, action-lifecycle, scroll   the show helpers
 */
export * from './cursor.js';
export * from './tour-presenter.js';
export * from './attention.js';
export * from './contracts.js';
export * from './kinematics.js';
export * from './gesture-policy.js';
export * from './marker-geometry.js';
export * from './text-selection.js';
export * from './soundscape.js';
export * from './soundscape-cues.js';
export * from './soundscape-score.js';
export * from './media.js';
export * from './audio.js';
export * from './alignment.js';
export * from './state.js';
export * from './readiness.js';
export * from './interaction.js';
export * from './action-lifecycle.js';
export * from './scroll.js';
