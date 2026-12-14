// The stage scene of a tour: `@scene <path>` in a locale's show.md names a scene document (`robla-scene-v1`, or an
// older version read as it). The compiler pins it by the hash of its bytes and checks it against the tour: its line
// cues are turns of the tour spoken by their actor, every speaking actor is a `@cast` member, and an actor whose
// `@cast` avatar is a local file is that file.
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { sha256Hex } from './hash.js';
import { migrateScene, sceneShowErrors, validateScene } from './scene/format.js';

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/iu;

/**
 * The cast members whose avatar is a local file that differs from the one the scene placed.
 *
 * @param {import('./scene/format.js').SceneDocument} scene
 * @param {{ id: string, avatar: string }[]} cast
 * @param {string} showDir
 * @returns {string[]}
 */
function castMismatches(scene, cast, showDir) {
  let errors = [];
  for (let actor of scene.actors) {
    let member = cast.find((entry) => entry.id === actor.id);
    if (!member || SCHEME_RE.test(member.avatar) || member.avatar.startsWith('/')) continue;
    let file = resolve(showDir, member.avatar);
    if (!existsSync(file)) continue;
    let bytes = readFileSync(file);
    let id = JSON.parse(bytes.toString('utf8')).id;
    if (id !== actor.avatar) errors.push(`actor "${actor.id}" places avatar "${actor.avatar}", the @cast has "${id}"`);
    else if (actor.sha256 && sha256Hex(bytes) !== actor.sha256) errors.push(`actor "${actor.id}" was placed with another build of "${id}" than the @cast's`);
  }
  return errors;
}

/**
 * Compiles a show.md's `@scene` to `{ src, sha256 }`: `src` as written (relative to show.md) and the SHA-256 of the
 * file. Refuses a missing or invalid file and a scene that disagrees with the tour (see sceneShowErrors).
 *
 * @param {{
 *   root: string,
 *   show: import('./catalog.js').CatalogShow,
 *   turns: Map<string, { persona?: string }>,
 * }} options `turns` are the tour's narration turns by id
 * @returns {{ scene: { src: string, sha256: string } | null, errors: Array<{ file: string, line: number, message: string }> }}
 */
export function compileShowScene({ root, show, turns }) {
  let fail = (message) => ({
    scene: null,
    errors: [{
      file: show.file,
      line: 1,
      message: `@scene ${show.scene}: ${message}`,
    }],
  });
  if (SCHEME_RE.test(show.scene) || show.scene.startsWith('/')) return fail('takes a path relative to show.md');
  if (basename(show.scene) !== 'scene.json') return fail('names the scene.json of a scene folder');
  let showDir = dirname(join(root, show.file));
  let file = resolve(showDir, show.scene);
  if (!existsSync(file)) return fail('no such file');
  let bytes = readFileSync(file);
  let scene;
  try {
    scene = migrateScene(JSON.parse(bytes.toString('utf8')));
  } catch (error) {
    return fail(`not JSON: ${error.message}`);
  }
  let { valid, errors } = validateScene(scene);
  if (!valid) return fail(errors.join('; '));
  let mismatches = [
    ...sceneShowErrors(scene, {
      cast: show.cast,
      turns,
    }),
    ...castMismatches(scene, show.cast, showDir),
  ];
  if (mismatches.length) return fail(mismatches.join('; '));
  return {
    scene: {
      src: show.scene,
      sha256: sha256Hex(bytes),
    },
    errors: [],
  };
}
