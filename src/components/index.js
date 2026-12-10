/**
 * `robla/components`: the robla web components, built on Symbiote.js (a peer dependency). Importing this entry
 * registers every component; the engine entries (`robla/player`, `robla/avatar`, ...) stay dependency-free.
 */
export { ROBLA_LABELS_EN, applyLabels } from './labels.js';
export { RoblaLogo } from './robla-logo.js';
export { RoblaCaptions } from './robla-captions.js';
export { RoblaPlayer } from './robla-player.js';
export { RoblaAvatar } from './robla-avatar.js';
export { createCast } from './cast.js';
