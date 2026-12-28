// A preset stores framing in one composition's coordinates. Timing and cuts belong to the edit.
export const MAX_CAMERA_PRESETS = 32;
export const MAX_PRESET_NAME = 64;

const FRAME = {
  x: ['number', true],
  y: ['number', true],
  z: ['number', true],
  shotDepth: ['positive', false],
};

/** Camera vocabulary shared by timed keys and named frames. */
export const CAMERA_SHAPE = {
  focusDepth: ['positive', true],
  aperture: ['atLeastZero', false],
  presets: [[{ name: ['text', true], ...FRAME }], false],
  keys: [[{ atMs: ['number', true], ...FRAME, cut: ['flag', false] }], true],
};

/**
 * Copy the frame into a new key. Deleting or updating the preset leaves existing keys untouched.
 * @param {import('./format.js').SceneCameraPreset} preset
 * @param {number} atMs
 * @param {boolean} [cut] Hold the previous shot until the key.
 * @returns {import('./format.js').SceneCameraKey}
 */
export function cameraKeyFromPreset({ x, y, z, shotDepth }, atMs, cut = false) {
  let key = { atMs, x, y, z };
  if (shotDepth !== undefined) key.shotDepth = shotDepth;
  if (cut) key.cut = true;
  return key;
}

/**
 * Check the names after validating the individual camera fields.
 * @param {import('./format.js').SceneCameraPreset[]} presets
 * @param {string} path
 * @returns {string[]}
 */
export function cameraPresetErrors(presets = [], path) {
  let names = new Set();
  let errors = [];
  if (presets.length > MAX_CAMERA_PRESETS) errors.push(`${path}: at most ${MAX_CAMERA_PRESETS} presets`);
  presets.forEach(({ name }, index) => {
    let field = `${path}[${index}].name`;
    if (!name || name !== name.trim() || name.length > MAX_PRESET_NAME || /[\r\n\t]/u.test(name)) {
      errors.push(`${field}: use a trimmed name of 1 to ${MAX_PRESET_NAME} characters on one line`);
    }
    if (names.has(name)) errors.push(`${field}: duplicate preset name "${name}"`);
    names.add(name);
  });
  return errors;
}
