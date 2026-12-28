import { cameraKeyFromPreset, cameraPresetErrors, MAX_CAMERA_PRESETS } from '../../scene/camera-presets.js';
import { stateAt } from '../../scene/timeline.js';
import { EDITOR_TEXT } from './editor-text.js';
import { keyAt } from './scene-edits.js';
import { row } from './scene-field-rows.js';

const TEXT = EDITOR_TEXT.scene;

// Keep unfinished names and the selected shot through scrubs, outside the scene and its history.
let drafts = new WeakMap();

/**
 * Keep an existing key's exact timestamp when the playhead is on its timeline frame.
 * @param {import('./scene-session.js').SceneSession} session
 */
function cameraAtPlayhead(session) {
  let { doc, composition, playheadMs } = session.state;
  let { keys, presets = [] } = doc.compositions[composition].camera;
  let { index } = keyAt(doc, 'camera', composition, playheadMs);
  let atMs = keys[index]?.atMs ?? Math.round(playheadMs);
  return {
    composition,
    presets,
    index,
    atMs,
    canCut: atMs > keys[0]?.atMs,
  };
}

/**
 * The active composition owns its presets. Each action edits the session copy once.
 * @param {import('./scene-session.js').SceneSession} session
 */
export function cameraPresetFields(session) {
  let { composition, presets, canCut } = cameraAtPlayhead(session);
  if (!drafts.has(session)) drafts.set(session, {});
  let draft = (drafts.get(session)[composition] ??= {
    name: '',
    selected: '',
  });
  if (!presets.some((item) => item.name === draft.selected)) draft.selected = presets[0]?.name ?? '';

  let save = () => {
    let name = draft.name.trim();
    if (presets.length >= MAX_CAMERA_PRESETS) return session.set({
      notice: TEXT.presetLimit,
    });
    if (session.state.errors.length) return session.set({
      notice: TEXT.unsavedInvalid,
    });
    let { atMs } = cameraAtPlayhead(session);
    let { camera, shotDepth } = stateAt(session.state.doc, composition, atMs);
    let preset = {
      name,
      x: camera.x,
      y: camera.y,
      z: camera.z,
      ...(shotDepth === undefined ? {} : { shotDepth }),
    };
    if (cameraPresetErrors([...presets, preset], 'camera.presets').length) return session.set({
      notice: TEXT.invalidPreset,
    });
    draft.name = '';
    draft.selected = name;
    session.edit((doc) => {
      (doc.compositions[composition].camera.presets ??= []).push(preset);
    });
    session.set({
      notice: TEXT.presetSaved(name),
    });
  };

  /** @param {boolean} cut */
  let apply = (cut) => {
    let preset = presets.find((item) => item.name === draft.selected);
    let at = cameraAtPlayhead(session);
    let key = cameraKeyFromPreset(preset, at.atMs, cut && at.canCut);
    session.edit((doc) => {
      let keys = doc.compositions[composition].camera.keys;
      if (at.index >= 0) keys[at.index] = key;
      else {
        keys.push(key);
        keys.sort((a, b) => a.atMs - b.atMs);
      }
    });
  };

  let remove = () => session.edit((doc) => {
    let camera = doc.compositions[composition].camera;
    camera.presets = camera.presets.filter((item) => item.name !== draft.selected);
    if (!camera.presets.length) delete camera.presets;
  });

  let rows = [row('presetName', draft.name, (name) => {
    draft.name = name;
  }, {
    type: 'text',
  })];
  let actions = [{
    id: 'save-preset',
    label: TEXT.savePreset,
    run: save,
  }];
  if (presets.length) {
    rows.push(row('cameraPreset', draft.selected, (name) => {
      draft.selected = name;
    }, {
      type: 'choice',
      options: presets.map(({ name }) => ({
        value: name,
        label: name,
      })),
    }));
    actions.push({
      id: 'apply-preset',
      label: TEXT.applyPreset,
      run: () => apply(false),
    });
    if (canCut) actions.push({
      id: 'cut-preset',
      label: TEXT.cutPreset,
      run: () => apply(true),
    });
    actions.push({
      id: 'remove-preset',
      label: TEXT.removePreset,
      run: remove,
    });
  }
  return {
    rows,
    actions,
  };
}
