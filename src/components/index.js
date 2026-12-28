/**
 * `robla/components`: the robla web components, built on Symbiote.js (a peer dependency). Importing this entry
 * registers every component; the engine entries (`robla/player`, `robla/avatar`, ...) stay dependency-free.
 * `<robla-avatar-inspector>` is not registered here: it needs symbiote-ui, so it has its own entry
 * (`robla/components/robla-avatar-inspector`).
 */
export { ROBLA_INSPECTOR_LABELS_EN, ROBLA_LABELS_EN, applyLabels } from './labels.js';
export { RoblaLogo } from './robla-logo.js';
export { RoblaCaptions } from './robla-captions.js';
export { RoblaPlayer } from './robla-player.js';
export { RoblaAvatar } from './robla-avatar.js';
export { RoblaScene } from './robla-scene.js';
export { RoblaSceneMenu, sceneMenuLabels } from './robla-scene-menu.js';
export { createCast } from './cast.js';
