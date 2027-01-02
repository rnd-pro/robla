// Production tools for building avatars in Node: the catalog, the workspace and passports of a character, and the
// one command module the editor and agents share. Not for pages: the public runtime is `robla/avatar`.
export { checkSceneFolder } from './scene-check.js';
export * from './catalog.js';
export * from './workspace.js';
export * from './passport.js';
export { ALPHA_NOISE_MAX, ALPHA_SOLID, SPECK_CONTENT_ALPHA, SPECK_PIXELS, alphaNoise, noiseFindings } from './alpha.js';
export * from './register.js';
export * from './commands.js';
export { inspectGraph, planPart, readyBranch, recordGeneration } from './production-graph.js';
export { rehearseAvatar } from '../avatar/rehearsal.js';
export { rehearseFrame } from './frame-rehearsal.js';
export * from './overrides.js';
