// The commands of a scene folder (`robla-scene-v1`), for the editor's Scene workspace and its agent tools. The page
// edits a copy of the document and saves it whole; the other writes bring files into the folder: an image under
// `layers/`, or a served character's packed avatar under `avatars/<avatarId>/`, copied so that the scene plays on
// any static server. A character folder is only ever read. Every write validates the whole document first and
// writes nothing when it is refused.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, sep } from 'node:path';

import { resolveGestures, resolveMoods } from '../avatar/moods.js';
import { sha256Hex } from '../hash.js';
import { SCENE_COMPOSITIONS, SCENE_SCHEMA, migrateScene, validateScene } from '../scene/validate.js';
import { LIVE_AVATAR, LIVE_OVERRIDES } from './commands.js';
import { assertWriter, writeAtomic } from './lock.js';
import { checkSceneFolder, imageSize, SCENE_FILE } from './scene-check.js';
import { createSoundCommands } from './scene-sound-commands.js';

/** The writer lock of a scene folder (lock.js). */
export const SCENE_LOCK = 'scene.lock';
const LAYERS_DIR = 'layers';
const AVATARS_DIR = 'avatars';
const POSTERS_DIR = 'posters';
const IMAGE_TYPES = new Set([
  '.png',
  '.webp',
  '.svg',
]);
/** The largest image an upload may bring, in bytes. */
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;
const BLANK = {
  durationMs: 10000,
  desktop: {
    width: 1600,
    height: 900,
  },
  portrait: {
    width: 900,
    height: 1600,
  },
};
/** Where a newly added actor stands: the middle of the desktop stage, this share of its height tall. */
const ACTOR_SHARE = 0.6;
const ACTOR_DEPTH = 3;

/**
 * An id of the scene vocabulary ([a-z0-9-]+) from a name.
 *
 * @param {string} name
 */
function idFrom(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9-]+/gu, '-').replace(/^-+|-+$/gu, '') || 'item';
}

/**
 * A blank scene: both compositions with a camera at rest, and nothing placed yet.
 *
 * @param {string} id
 * @param {string} [title]
 */
export function blankScene(id, title) {
  let composition = (stage) => ({
    stage: { ...stage },
    restAtMs: 0,
    camera: {
      focusDepth: ACTOR_DEPTH,
      keys: [
        {
          atMs: 0,
          x: 0,
          y: 0,
          z: 0,
        },
      ],
    },
  });
  return {
    schemaVersion: SCENE_SCHEMA,
    id,
    ...(title ? { title } : {}),
    durationMs: BLANK.durationMs,
    loop: true,
    assets: [],
    layers: [],
    actors: [],
    cues: [],
    compositions: {
      desktop: composition(BLANK.desktop),
      portrait: composition(BLANK.portrait),
    },
  };
}

/**
 * What an avatar offers a scene: its id, size, states and gestures, and the hash of its avatar.json bytes.
 *
 * @param {any} avatar
 * @param {Buffer} bytes
 */
function avatarSummary(avatar, bytes) {
  let gestures = Object.keys(resolveGestures(avatar).custom);
  if (avatar.parameters?.some((parameter) => parameter.id === 'arm.r')) gestures.push('wave');
  return {
    avatar: avatar.id,
    title: avatar.title ?? avatar.id,
    canvas: avatar.canvas,
    states: Object.keys(resolveMoods(avatar)),
    gestures,
    sha256: sha256Hex(bytes),
  };
}

/**
 * The files of a packed avatar beside its avatar.json: the atlas and its variants.
 *
 * @param {any} avatar
 */
function atlasFiles(avatar) {
  return [
    avatar.atlas.file,
    ...(avatar.atlas.variants ?? []).map((variant) => variant.file),
  ];
}

/**
 * @param {string} folder
 * @param {string} path relative to the folder
 */
function inside(folder, path) {
  let target = join(folder, path);
  let rel = relative(folder, target);
  return rel && !rel.startsWith('..') && !rel.startsWith(sep) ? target : null;
}

/**
 * The scene commands, run with the scene folder the endpoint supplies.
 *
 * @param {{ characters?: () => Array<{ id: string, folder: string }> }} [options] the character tabs the server
 *   serves, whose packed avatars a scene may take
 */
export function createSceneCommands({ characters = () => [] } = {}) {
  let readScene = (folder) => {
    let file = join(folder, SCENE_FILE);
    // An older version is read as the current one, and saved as it.
    return existsSync(file) ? migrateScene(JSON.parse(readFileSync(file, 'utf8'))) : null;
  };
  let sceneOf = (folder) => {
    let scene = readScene(folder);
    if (!scene) throw new Error(`no ${SCENE_FILE} in this folder yet; run scene.create first`);
    return scene;
  };
  let writeScene = (folder, scene) => {
    let { valid, errors } = validateScene(scene);
    if (!valid) throw new Error(`scene invalid: ${errors.join('; ')}`);
    assertWriter(folder, SCENE_LOCK);
    writeAtomic(join(folder, SCENE_FILE), `${JSON.stringify(scene, null, 2)}\n`);
    return sha256Hex(readFileSync(join(folder, SCENE_FILE)));
  };
  let character = (id) => {
    let entry = characters().find((item) => item.id === id);
    if (!entry) throw new Error(`no character tab ${id}; the character tabs are ${characters().map((item) => item.id).join(', ') || 'none'}`);
    let file = join(entry.folder, LIVE_AVATAR);
    if (!existsSync(file)) throw new Error(`${id} has no packed avatar (${LIVE_AVATAR}) yet`);
    let bytes = readFileSync(file);
    return {
      ...entry,
      bytes,
      avatar: JSON.parse(bytes.toString('utf8')),
    };
  };
  /** Copies a character's packed avatar (avatar.json, atlases, tuned overrides) into avatars/<avatarId>/. */
  let copyAvatar = (folder, packed) => {
    let from = dirname(join(packed.folder, LIVE_AVATAR));
    let to = join(folder, AVATARS_DIR, idFrom(packed.avatar.id));
    for (let file of atlasFiles(packed.avatar)) {
      let source = inside(from, file);
      let target = inside(to, file);
      if (!source || !target || !existsSync(source)) throw new Error(`${packed.id}: atlas ${file} is missing from its packed avatar`);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
    let overrides = join(packed.folder, LIVE_OVERRIDES);
    if (existsSync(overrides)) copyFileSync(overrides, join(to, basename(LIVE_OVERRIDES)));
    writeAtomic(join(to, 'avatar.json'), packed.bytes);
    return {
      src: `${AVATARS_DIR}/${idFrom(packed.avatar.id)}/avatar.json`,
      overrides: existsSync(overrides) ? `${AVATARS_DIR}/${idFrom(packed.avatar.id)}/${basename(LIVE_OVERRIDES)}` : null,
    };
  };
  /** A smaller copy of an asset's image, already in layers/, as the asset's variant. */
  let variantOf = (folder, src) => {
    let target = typeof src === 'string' && src.startsWith(`${LAYERS_DIR}/`) ? inside(folder, src) : null;
    if (!target) throw new Error(`variant ${src} is not inside ${LAYERS_DIR}/`);
    let size = existsSync(target) ? imageSize(readFileSync(target)) : null;
    if (!size) throw new Error(`variant ${src} is not a PNG, WebP or SVG image in the folder`);
    return {
      src,
      ...size,
    };
  };
  let images = (folder) => {
    let root = join(folder, LAYERS_DIR);
    if (!existsSync(root)) return [];
    return readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && IMAGE_TYPES.has(extname(entry.name).toLowerCase()))
      .map((entry) => relative(folder, join(entry.parentPath ?? entry.path, entry.name)).split(sep).join('/'))
      .sort();
  };

  /** @type {Record<string, { description: string, run: (args: any) => any }>} */
  let commands = {
    'scene.get': {
      description: 'The scene document (null before scene.create) with its validation errors. Your scene.save is based on the revision this read returns.',
      run: ({ folder }) => {
        let scene = readScene(folder);
        return {
          scene,
          errors: scene ? validateScene(scene).errors : [],
        };
      },
    },
    'scene.avatars': {
      description: 'Avatars a scene can take: the packed avatars of the character tabs, and those already copied into the scene folder, each with its states, gestures and hash.',
      run: ({ folder }) => [
        ...characters().flatMap((entry) => {
          let file = join(entry.folder, LIVE_AVATAR);
          if (!existsSync(file)) return [];
          let bytes = readFileSync(file);
          return [{
            source: 'character',
            character: entry.id,
            ...avatarSummary(JSON.parse(bytes.toString('utf8')), bytes),
          }];
        }),
        ...(existsSync(join(folder, AVATARS_DIR)) ? readdirSync(join(folder, AVATARS_DIR)) : []).flatMap((name) => {
          let file = join(folder, AVATARS_DIR, name, 'avatar.json');
          if (!existsSync(file)) return [];
          let bytes = readFileSync(file);
          return [{
            source: 'scene',
            src: `${AVATARS_DIR}/${name}/avatar.json`,
            ...avatarSummary(JSON.parse(bytes.toString('utf8')), bytes),
          }];
        }),
      ],
    },
    'scene.assets': {
      description: 'The images under the scene folder\'s layers/: size, bytes, hash and the asset that registers each, as its image or a variant (null for none yet).',
      run: ({ folder }) => {
        let scene = readScene(folder);
        return images(folder).map((file) => {
          let bytes = readFileSync(join(folder, file));
          return {
            file,
            ...(imageSize(bytes) ?? {}),
            bytes: bytes.length,
            sha256: sha256Hex(bytes),
            asset: scene?.assets.find((asset) => asset.src === file || asset.variants?.some((variant) => variant.src === file))?.id ?? null,
          };
        });
      },
    },
    'scene.check': {
      description: 'The scene\'s file checks as findings with a severity: hard (does not play as written), gate (blocks acceptance) or advisory.',
      run: ({ folder, uncut = [] }) => {
        let { sha256, findings, transferBytes } = checkSceneFolder(folder, { uncut });
        return {
          sha256,
          findings,
          transferBytes,
        };
      },
    },
    'scene.create': {
      description: 'Write a blank scene (both compositions, a camera at rest, nothing placed) into a folder that has none.',
      run: ({ folder, id, title }) => {
        if (readScene(folder)) throw new Error(`${SCENE_FILE} exists already`);
        let scene = blankScene(id ?? idFrom(basename(folder)), title);
        return {
          scene,
          sha256: writeScene(folder, scene),
        };
      },
    },
    'scene.save': {
      description: 'Save the whole scene document; it is validated first and nothing is written when it is refused.',
      run: ({ folder, scene }) => ({
        file: SCENE_FILE,
        sha256: writeScene(folder, scene),
      }),
    },
    'scene.asset.add': {
      description: 'Register an image as an asset: an unregistered file of layers/, or an upload (name and base64 data) written to layers/, with smaller copies already in layers/ as its variants. Place it with scene.save.',
      run: ({ folder, file, name, data, id, origin, note, variants = [] }) => {
        let scene = sceneOf(folder);
        let upload = null;
        let src = file;
        if (!file) {
          if (!name || !data) throw new Error('give file, or name and data');
          if (name !== basename(name)) throw new Error('name is a file name, without folders');
          upload = Buffer.from(data, 'base64');
          if (upload.length > MAX_UPLOAD_BYTES) throw new Error(`the image is over ${MAX_UPLOAD_BYTES} bytes`);
          src = `${LAYERS_DIR}/${name}`;
          if (existsSync(join(folder, src))) throw new Error(`${src} exists already; register it by file`);
        }
        if (!IMAGE_TYPES.has(extname(src).toLowerCase())) throw new Error(`${src}: assets are .png, .webp or .svg images`);
        let target = src.startsWith(`${LAYERS_DIR}/`) ? inside(folder, src) : null;
        if (!target) throw new Error(`${src} is not inside ${LAYERS_DIR}/`);
        let bytes = upload ?? (existsSync(target) ? readFileSync(target) : null);
        if (!bytes) throw new Error(`${src} is missing`);
        let size = imageSize(bytes);
        if (!size) throw new Error(`${src} is not a PNG, WebP or SVG image`);
        if (scene.assets.some((asset) => asset.src === src)) throw new Error(`${src} is registered already`);
        let assetId = id ?? idFrom(basename(src, extname(src)));
        if (scene.assets.some((asset) => asset.id === assetId)) throw new Error(`asset id ${assetId} is taken`);
        let asset = {
          id: assetId,
          src,
          ...size,
          sha256: sha256Hex(bytes),
          ...(variants.length ? { variants: variants.map((variant) => variantOf(folder, variant)) } : {}),
          origin,
          ...(note ? { note } : {}),
        };
        let next = {
          ...scene,
          assets: [
            ...scene.assets,
            asset,
          ],
        };
        let { valid, errors } = validateScene(next);
        if (!valid) throw new Error(`scene invalid: ${errors.join('; ')}`);
        if (upload) {
          assertWriter(folder, SCENE_LOCK);
          mkdirSync(dirname(target), { recursive: true });
          writeAtomic(target, upload);
        }
        return {
          asset,
          sha256: writeScene(folder, next),
        };
      },
    },
    'scene.poster.save': {
      description: 'Save a composition\'s poster, the rest frame shown before the stage plays and in its place without WebGL2: a WebP written to posters/<composition>.webp and named in the scene\'s fallback.',
      run: ({ folder, composition, data }) => {
        let scene = sceneOf(folder);
        if (!SCENE_COMPOSITIONS.includes(composition)) throw new Error(`composition is one of ${SCENE_COMPOSITIONS.join(', ')}`);
        let bytes = Buffer.from(data, 'base64');
        if (bytes.length > MAX_UPLOAD_BYTES) throw new Error(`the image is over ${MAX_UPLOAD_BYTES} bytes`);
        if (!imageSize(bytes) || bytes.subarray(8, 12).toString('latin1') !== 'WEBP') throw new Error('a poster is a WebP image');
        let src = `${POSTERS_DIR}/${composition}.webp`;
        let next = {
          ...scene,
          fallback: {
            ...scene.fallback,
            posters: {
              ...scene.fallback?.posters,
              [composition]: src,
            },
          },
        };
        let { valid, errors } = validateScene(next);
        if (!valid) throw new Error(`scene invalid: ${errors.join('; ')}`);
        assertWriter(folder, SCENE_LOCK);
        mkdirSync(join(folder, POSTERS_DIR), { recursive: true });
        writeAtomic(join(folder, src), bytes);
        return {
          poster: src,
          ...imageSize(bytes),
          sha256: writeScene(folder, next),
        };
      },
    },
    'scene.actor.add': {
      description: 'Add an actor: a character tab\'s packed avatar copied into avatars/<avatarId>/ (avatar.json, atlases, tuned overrides; never sources), or an avatar already there. It stands in the middle of the stage, pinned by its hash.',
      run: ({ folder, character: tab, avatar: avatarId, id }) => {
        let scene = sceneOf(folder);
        let placedWith;
        if (tab) {
          let packed = character(tab);
          let existing = join(folder, AVATARS_DIR, idFrom(packed.avatar.id), 'avatar.json');
          if (existsSync(existing) && sha256Hex(readFileSync(existing)) !== sha256Hex(packed.bytes)) {
            throw new Error(`avatars/${idFrom(packed.avatar.id)} holds another build of ${packed.avatar.id}; run scene.actor.refresh to take the new one`);
          }
          placedWith = {
            avatar: packed.avatar,
            bytes: packed.bytes,
            copy: () => copyAvatar(folder, packed),
          };
        } else if (avatarId) {
          let src = `${AVATARS_DIR}/${idFrom(avatarId)}/avatar.json`;
          let file = join(folder, src);
          if (!existsSync(file)) throw new Error(`no ${src} in the scene folder`);
          let bytes = readFileSync(file);
          let overrides = join(dirname(file), basename(LIVE_OVERRIDES));
          placedWith = {
            avatar: JSON.parse(bytes.toString('utf8')),
            bytes,
            copy: () => ({
              src,
              overrides: existsSync(overrides) ? `${AVATARS_DIR}/${idFrom(avatarId)}/${basename(LIVE_OVERRIDES)}` : null,
            }),
          };
        } else {
          throw new Error('give character or avatar');
        }
        let actorId = id ?? idFrom(placedWith.avatar.id);
        if (scene.actors.some((actor) => actor.id === actorId)) throw new Error(`actor id ${actorId} is taken`);
        let { stage, camera } = scene.compositions.desktop;
        let nearest = Math.max(...Object.values(scene.compositions).flatMap((composition) => composition.camera.keys.map((key) => key.z)));
        let actor = {
          id: actorId,
          avatar: placedWith.avatar.id,
          src: `${AVATARS_DIR}/${idFrom(placedWith.avatar.id)}/avatar.json`,
          sha256: sha256Hex(placedWith.bytes),
          depth: Math.max(camera.focusDepth, nearest + 1),
          x: stage.width / 2,
          bottom: stage.height,
          height: Math.round(stage.height * ACTOR_SHARE),
          mood: 'idle',
          gaze: 'pointer',
        };
        let next = {
          ...scene,
          actors: [
            ...scene.actors,
            actor,
          ],
        };
        let { valid, errors } = validateScene(next);
        if (!valid) throw new Error(`scene invalid: ${errors.join('; ')}`);
        assertWriter(folder, SCENE_LOCK);
        let { overrides } = placedWith.copy();
        if (overrides) actor.overrides = overrides;
        return {
          actor,
          sha256: writeScene(folder, next),
        };
      },
    },
    'scene.actor.refresh': {
      description: 'Copy a character tab\'s rebuilt packed avatar in again, after a person confirms, and pin the actors that use it to the new hash.',
      run: ({ folder, character: tab }) => {
        let scene = sceneOf(folder);
        let packed = character(tab);
        let sha256 = sha256Hex(packed.bytes);
        let actors = scene.actors.filter((actor) => actor.avatar === packed.avatar.id);
        let next = {
          ...scene,
          actors: scene.actors.map((actor) => (actor.avatar === packed.avatar.id ? {
            ...actor,
            sha256,
          } : actor)),
        };
        let { valid, errors } = validateScene(next);
        if (!valid) throw new Error(`scene invalid: ${errors.join('; ')}`);
        assertWriter(folder, SCENE_LOCK);
        copyAvatar(folder, packed);
        return {
          avatar: packed.avatar.id,
          actors: actors.map((actor) => actor.id),
          sha256: writeScene(folder, next),
        };
      },
    },
    ...createSoundCommands({
      readScene,
      sceneOf,
      writeScene,
      assertWriter: (folder) => assertWriter(folder, SCENE_LOCK),
    }),
  };
  return {
    commands,
    /**
     * @param {string} name
     * @param {any} args
     */
    run: (name, args) => {
      let command = commands[name];
      if (!command) throw new Error(`unknown scene command ${name}`);
      return command.run(args);
    },
  };
}
