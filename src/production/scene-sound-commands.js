// The sound commands of a scene folder: the sound library robla ships (assets/sounds/: clips synthesized by
// scripts/scene-sounds.mjs, each with its provenance and rights in library.json) and the clips the folder holds, and
// adding a library sound to a scene: its clips copied into `sounds/`, registered with their provenance, its track and
// a source with the library's defaults. This is where other sound providers (a generator, a processor, a larger
// library) would hand their files to a scene: a file in `sounds/` registered as a clip with its origin and note.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sha256Hex } from '../hash.js';
import { validateScene } from '../scene/validate.js';

export const SOUNDS_DIR = 'sounds';
const LIBRARY_DIR = fileURLToPath(new URL('../../assets/sounds/', import.meta.url));
/** How far behind the stage a placed sound starts, in multiples of the camera's focus depth. */
const PLACED_DEPTH = 3;

/** @type {any} */
let library = null;

/**
 * The sound library robla ships: `files` (each clip's file, length, bytes, hash, origin, recipe, seed, credit and
 * license), `tracks` and `sounds` (variant clips and the source fields a scene uses them with).
 */
export function readSoundLibrary() {
  library ??= JSON.parse(readFileSync(join(LIBRARY_DIR, 'library.json'), 'utf8'));
  return library;
}

/** @param {string[]} taken @param {string} base */
function freeId(taken, base) {
  let id = base;
  for (let count = 2; taken.includes(id); count += 1) id = `${base}-${count}`;
  return id;
}

/** The ids of everything on a scene's stage: a new source takes one none of them has. */
function stageIds(scene) {
  return [
    ...scene.layers,
    ...scene.actors,
    ...(scene.atmosphere?.fog ?? []),
    ...(scene.atmosphere?.dust ?? []),
    ...(scene.atmosphere?.particles ?? []),
    ...(scene.cues ?? []),
    ...(scene.sound?.sources ?? []),
  ].map((item) => item.id);
}

/**
 * A library sound as a new source of a scene, with the clips and track it needs added: a sound heard from a place
 * starts in the middle of the stage behind the focus; a gesture sound follows the first actor.
 *
 * @param {any} scene a copy to change
 * @param {any} entry a library sound
 * @param {string} [id]
 */
export function addLibrarySound(scene, entry, id) {
  let shipped = readSoundLibrary();
  let sound = (scene.sound ??= {
    clips: [],
    tracks: [],
    sources: [],
  });
  for (let clipId of entry.clips) {
    let file = shipped.files.find((item) => item.id === clipId);
    if (sound.clips.some((clip) => clip.id === clipId)) continue;
    sound.clips.push({
      id: clipId,
      src: `${SOUNDS_DIR}/${file.file}`,
      durationMs: file.durationMs,
      sha256: file.sha256,
      origin: file.origin,
      library: file.id,
      note: `${file.credit} ${file.license}.`,
    });
  }
  let { track, ...use } = entry.use;
  if (!sound.tracks.some((item) => item.id === track)) sound.tracks.push(structuredClone(shipped.tracks.find((item) => item.id === track)));
  let source = {
    id: id ?? freeId(stageIds(scene), entry.id),
    track,
    clips: [...entry.clips],
    ...structuredClone(use),
  };
  if (use.trigger === 'gesture') {
    if (!scene.actors.length) throw new Error(`${entry.id} follows an actor's gesture: add an actor first`);
    source.bind = scene.actors[0].id;
  } else if (use.range) {
    let { stage, camera } = scene.compositions.desktop;
    source.at = {
      x: Math.round(stage.width / 2),
      y: Math.round(stage.height / 3),
      depth: camera.focusDepth * PLACED_DEPTH,
    };
  }
  sound.sources.push(source);
  return source;
}

/**
 * The sound commands, with the scene folder helpers of createSceneCommands.
 *
 * @param {{
 *   readScene: (folder: string) => any,
 *   sceneOf: (folder: string) => any,
 *   writeScene: (folder: string, scene: any) => string,
 *   assertWriter: (folder: string) => void,
 * }} helpers `assertWriter` throws unless this server holds the folder's writer lock
 */
export function createSoundCommands({ readScene, sceneOf, writeScene, assertWriter }) {
  return {
    'scene.sounds': {
      description: 'The sound library robla ships (its tracks, and its sounds: variant clips with their length, bytes, origin, credit, license and waveform outline, and the source fields a scene uses them with) and the sound files in the scene folder\'s sounds/ with the clip that registers each and, for a library file, its outline.',
      run: ({ folder }) => {
        let shipped = readSoundLibrary();
        let scene = readScene(folder);
        let root = join(folder, SOUNDS_DIR);
        return {
          tracks: shipped.tracks,
          sounds: shipped.sounds.map((entry) => ({
            ...entry,
            files: entry.clips.map((clipId) => {
              let { id, durationMs, bytes, origin, credit, license, peaks } = shipped.files.find((file) => file.id === clipId);
              return {
                id,
                durationMs,
                bytes,
                origin,
                credit,
                license,
                peaks,
              };
            }),
          })),
          files: (existsSync(root) ? readdirSync(root) : []).sort().map((name) => {
            let bytes = readFileSync(join(root, name));
            let src = `${SOUNDS_DIR}/${name}`;
            let sha256 = sha256Hex(bytes);
            return {
              file: src,
              bytes: bytes.length,
              sha256,
              clip: scene?.sound?.clips.find((clip) => clip.src === src)?.id ?? null,
              peaks: shipped.files.find((file) => file.sha256 === sha256)?.peaks ?? null,
            };
          }),
        };
      },
    },
    'scene.sound.add': {
      description: 'Add a library sound (robla_scene_sounds lists them) as a new source: its clips are copied into sounds/ and registered with their provenance, its track is added when missing, and the source takes the library\'s gain, trigger, timing, range and variation. A placed sound starts in the middle of the stage; a gesture sound follows the first actor. Change it with scene.save.',
      run: ({ folder, sound: soundId, id }) => {
        let scene = structuredClone(sceneOf(folder));
        let shipped = readSoundLibrary();
        let entry = shipped.sounds.find((item) => item.id === soundId);
        if (!entry) throw new Error(`no library sound ${soundId}; the library has ${shipped.sounds.map((item) => item.id).join(', ')}`);
        let source = addLibrarySound(scene, entry, id);
        let { valid, errors } = validateScene(scene);
        if (!valid) throw new Error(`scene invalid: ${errors.join('; ')}`);
        assertWriter(folder);
        let copies = entry.clips.map((clipId) => {
          let file = shipped.files.find((item) => item.id === clipId);
          let target = join(folder, SOUNDS_DIR, file.file);
          let present = existsSync(target);
          if (present && sha256Hex(readFileSync(target)) !== file.sha256) throw new Error(`${SOUNDS_DIR}/${file.file} is another file already: rename it first`);
          return present ? null : [join(LIBRARY_DIR, file.file), target];
        }).filter(Boolean);
        mkdirSync(join(folder, SOUNDS_DIR), { recursive: true });
        for (let [from, to] of copies) copyFileSync(from, to);
        return {
          source,
          sha256: writeScene(folder, scene),
        };
      },
    },
  };
}
