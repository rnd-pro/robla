import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

import {
  DEFAULT_WORDS_PER_MINUTE,
  alignNarrationWords,
  estimateNarrationTimings,
} from './align.js';
import { BUILT_IN_PERFORMERS, readShowCatalog } from './catalog.js';
import { fitNarrationTimings } from './word-align.js';
import { canonicalizeJson, sha256Hex } from './hash.js';
import { SUPPORTED_AUDIO_PROFILES } from './manifest.js';
import { SHOWMD_V1_NARRATION_MODES } from './parser.js';
import { COMPILED_PROJECT_SCHEMA } from './project-schema.js';
import { compileShowScene } from './show-scene.js';
import { compileTrack } from './track.js';

export { COMPILED_PROJECT_SCHEMA };

export const DEFAULT_COMPILE_TIMING = Object.freeze({
  setupMarginMs: 600,
  setupGestureMs: Object.freeze({ navigate: 5800, focus: 3050, select: 3150, click: 3300, annotation: 3050 }),
  speech: Object.freeze({
    focus: Object.freeze({ leadMs: 1450, gestureDurationMs: 1200 }),
    annotation: Object.freeze({ leadMs: 1500, gestureDurationMs: 1200 }),
    select: Object.freeze({ leadMs: 1250, gestureDurationMs: 1000 }),
    click: Object.freeze({ leadMs: 1050, gestureDurationMs: 800 }),
    navigate: Object.freeze({ leadMs: 1050, gestureDurationMs: 800 }),
  }),
  scroll: Object.freeze({ gestureDurationMs: 1000, leadBeforeGestureMs: 1200 }),
  markerGestureMs: Object.freeze({
    oval: 3200,
    underline: 2000,
    arrow: 2000,
    route: 2000,
    'parallel-route': 3200,
    number: 1200,
  }),
  markerSettleMs: 300,
  montageFrameTravelMs: 900,
  quoteWords: 4,
});

const MARKERS = new Set(['oval', 'arrow', 'underline', 'route', 'parallel-route', 'number']);
const UNTIL = Object.freeze({ 'turn-end': { anchor: 'turn-end', offsetMs: 0 } });
const TRAILING_PUNCTUATION_RE = /[.,!?;:…»"')\]]+$/u;
const LEADING_PUNCTUATION_RE = /^[«"'([]+/u;
const SENTENCE_END_RE = /[.!?…]$/u;

const OPTION_READERS = Object.freeze({
  safe: (value) => ['safePath', value],
  frames: (value) => ['frames', numberList(value)],
  final: (value) => ['finalFrame', integer(value)],
  hold: (value) => ['frameHoldMs', integer(value)],
  mode: (value) => ['mode', value],
  actions: (value) => ['actions', value.split(',')],
  persistent: (value) => ['persistent', value === 'true'],
  play: (value) => (value === 'settle' ? ['playOnSettle', true] : null),
});
const ANNOTATION_OPTIONS = new Set(['marker', 'series', 'label', 'intent', 'text']);

class CompileError extends Error {}

function integer(value) {
  let number = Number(value);
  if (!Number.isSafeInteger(number)) throw new CompileError(`"${value}" is not an integer`);
  return number;
}

function numberList(value) {
  return value.split(',').map(integer);
}

function defaultLayers(prefix) {
  return Object.freeze({
    narration: `${prefix}:layer:narration`,
    focus: `${prefix}:layer:focus`,
    annotation: `${prefix}:layer:annotation`,
    interaction: `${prefix}:layer:interaction`,
    state: `${prefix}:layer:state`,
    audio: `${prefix}:layer:audio`,
  });
}

function gestureLayer(id, kind, name, prefix) {
  return {
    collisionDomainId: `${prefix}:presenter-gesture`,
    id,
    kind,
    name,
    visualOwnerId: `${prefix}:presenter`,
  };
}

/**
 * @param {string} file
 * @param {any} scene
 */
export function readSceneMedia(file, scene) {
  if (!scene.audio || !scene.align) throw new CompileError('scene needs @audio and @align');
  let audioFile = resolve(dirname(file), scene.audio.path);
  let releaseDir = dirname(dirname(audioFile));
  let manifestFile = join(releaseDir, 'manifest.json');
  if (!existsSync(manifestFile)) throw new CompileError(`manifest.json not found next to ${scene.audio.path}`);
  let manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  let clip = manifest.clips?.find((item) => item.id === scene.id);
  if (!clip) throw new CompileError(`manifest.json has no clip "${scene.id}"`);
  let aligned = JSON.parse(readFileSync(resolve(dirname(file), scene.align.path), 'utf8'));
  if (aligned.hash !== clip.alignedSequenceHash) {
    throw new CompileError(`@align file is not the aligned sequence of clip "${scene.id}"`);
  }
  let ext = extname(audioFile).toLowerCase();
  let mediaType = manifest.profile?.mimeType || SUPPORTED_AUDIO_PROFILES[ext]?.mimeType || 'audio/mpeg';
  return {
    story: manifest.story,
    wavHash: `sha256:${clip.masterWavSha256}`,
    durationMs: clip.masterDurationMs,
    alignedSequenceHash: clip.alignedSequenceHash,
    alignmentFileHash: `sha256:${clip.alignedSequenceSha256}`,
    timelineHash: clip.timelineHash,
    mediaType,
    subtitle: aligned.turns.map((turn) => turn.transcript).join(' ').replace(/\s+/gu, ' ').trim(),
    words: aligned.turns.flatMap((turn) => (turn.words || []).map((word) => ({
      text: word.text,
      startMs: Number(word.startMs),
      endMs: Number(word.endMs),
    }))),
  };
}

/**
 * @param {{
 *   root: string,
 *   locale: string,
 *   show?: {
 *     id?: string,
 *     prefix?: string,
 *     metadataKey?: string,
 *     revision?: number,
 *     persona?: string,
 *     personas?: Record<string, { name: string, role: string }>,
 *     title?: string,
 *     conversationRevision?: string,
 *     source?: string,
 *     runtimePolicy?: Record<string, any>,
 *   },
 *   defaultSpeechWait?: 'explicit' | 'all',
 *   timing?: typeof DEFAULT_COMPILE_TIMING,
 *   computeCellHashes?: (projectInput: Record<string, any>) => Map<string, string>,
 *   validateProject?: (projectInput: Record<string, any>) => void,
 * }} options
 * @returns {{ project: Record<string, any> | null, errors: Array<{ file: string, line: number, message: string }> }}
 */
export function compileShowCatalog({
  root,
  locale,
  show = {},
  defaultSpeechWait = 'explicit',
  defaultNarrationMode = 'text',
  requireAudio = false,
  wordsPerMinute = DEFAULT_WORDS_PER_MINUTE,
  timing = DEFAULT_COMPILE_TIMING,
  computeCellHashes = null,
  validateProject = null,
}) {
  let idPrefix = show.prefix || show.id || 'show';
  let metadataKey = show.metadataKey || 'show';
  let showConfig = {
    id: show.id || 'show',
    revision: show.revision ?? 1,
    persona: show.persona || 'presenter',
    personas: show.personas || { presenter: { name: 'Presenter', role: 'presenter' } },
    title: show.title || 'Interactive Tour',
    conversationRevision: show.conversationRevision || `${idPrefix}-agent-context-v1`,
    source: show.source || 'robla-showmd-catalog',
    runtimePolicy: show.runtimePolicy || {},
  };
  let layers = defaultLayers(idPrefix);

  let catalog = readShowCatalog(root);
  let errors = [...catalog.errors];
  let mains = catalog.scenes.filter((item) => item.locale === locale);
  if (!mains.length) errors.push({ file: locale, line: 1, message: `no scenes for locale "${locale}"` });
  if (errors.length) return { project: null, errors };
  let shared = catalog.shows[locale] ?? null;
  if (shared?.frontmatter.title && !show.title) showConfig.title = shared.frontmatter.title;

  let scenes = [];
  for (let main of mains) {
    scenes.push({ file: main.mainFile, frontmatter: main.frontmatter, scene: main.scene, parent: null, main });
  }
  for (let main of mains) {
    if (!main.details) continue;
    scenes.push({
      file: main.detailsFile,
      frontmatter: main.detailsFrontmatter,
      scene: main.details,
      parent: main.scene.id,
      main,
    });
  }

  let narrations = [];
  let cueCells = [];
  let assets = [];
  let entries = {};
  let directives = {};
  let timings = {};
  let cellSources = {};
  let story = null;
  for (let item of scenes) {
    let fail = (line, message) => errors.push({ file: item.file, line, message });
    try {
      let mode = resolveSceneNarrationMode(item.frontmatter, item.scene, {
        defaultNarrationMode,
        requireAudio,
      });
      let media = mode === 'audio' ? readSceneMedia(join(root, item.file), item.scene) : null;
      let estimated = media ? null : estimateNarrationTimings(item.scene.words, { wordsPerMinute });
      if (media) story ??= media.story;
      let compiled = compileScene(item, fail, media, estimated, {
        idPrefix,
        layers,
        persona: showConfig.persona,
        locale,
        defaultSpeechWait,
        timing,
      });
      narrations.push(compiled.narration);
      cueCells.push(...compiled.cues, ...compiled.clips);
      Object.assign(directives, compiled.directives);
      Object.assign(cellSources, compiled.sources);
      if (media) {
        timings[item.scene.id] = {
          durationMs: media.durationMs,
          words: fitNarrationTimings(item.scene.words.map((word) => word.text).join(' '), media.words, locale).words,
        };
        assets.push({
          alignmentHash: media.alignedSequenceHash,
          contentHash: media.wavHash,
          durationMs: media.durationMs,
          id: `${idPrefix}:audio:${item.scene.id}`,
          kind: 'audio',
          mediaType: media.mediaType,
          sourceTimelineHash: media.timelineHash,
        });
      }
      entries[item.scene.id] = sceneEntry(item, media, estimated, mode);
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      fail(item.scene.heading, error.message);
    }
  }
  if (errors.length) return { project: null, errors };

  if (!story) {
    let firstLang = scenes[0]?.frontmatter?.lang || locale;
    story = {
      contractRevision: sha256Hex(canonicalizeJson({
        locale,
        scenes: scenes.map((item) => ({
          id: item.scene.id,
          speech: item.scene.words.map((word) => word.text).join(' '),
        })),
      })),
      narrationLocale: firstLang,
      version: 'robla-showmd-v1',
    };
  }

  let input = {
    assets,
    cells: [...narrations, ...cueCells],
    id: showConfig.id,
    layers: [
      { collisionDomainId: null, id: layers.narration, kind: 'narration', name: 'Narration', visualOwnerId: null },
      gestureLayer(layers.focus, 'focus', 'Focus', idPrefix),
      gestureLayer(layers.annotation, 'annotation', 'Annotation', idPrefix),
      gestureLayer(layers.interaction, 'interaction', 'Interaction', idPrefix),
      { collisionDomainId: null, id: layers.state, kind: 'state', name: 'State', visualOwnerId: null },
      { collisionDomainId: null, id: layers.audio, kind: 'audio', name: 'Narration audio', visualOwnerId: null },
    ],
    policy: {
      collisionDomains: [{ exclusive: true, id: `${idPrefix}:presenter-gesture`, name: `${showConfig.title} gesture` }],
      visualOwnerId: `${idPrefix}:presenter`,
    },
    revision: showConfig.revision,
    schemaVersion: COMPILED_PROJECT_SCHEMA,
    script: {
      grounding: { sources: [] },
      locale,
      metadata: {
        [metadataKey]: {
          contractRevision: story.contractRevision,
          conversationRevision: showConfig.conversationRevision,
          directives,
          entries,
          narrationLocale: story.narrationLocale,
          runtimePolicy: showConfig.runtimePolicy,
          storyVersion: story.version,
        },
      },
      personas: Object.fromEntries(
        Object.entries(showConfig.personas).map(([id, persona]) => [id, { locale, ...persona }]),
      ),
      profile: 'full',
      source: showConfig.source,
      title: showConfig.title,
    },
  };

  if (shared?.cast.length) {
    let known = new Set([...BUILT_IN_PERFORMERS, ...shared.cast.map((member) => member.id)]);
    let unknown = narrations.findIndex((cell) => !known.has(cell.turn.persona));
    if (unknown >= 0) {
      let message = `the persona "${narrations[unknown].turn.persona}" is not in the @cast of show.md`;
      return { project: null, errors: [{ file: scenes[unknown].file, line: 1, message }] };
    }
    input.cast = shared.cast;
  }

  if (shared?.scene) {
    let stage = compileShowScene({
      root,
      show: shared,
      turns: new Map(narrations.map((cell) => [cell.turn.id, cell.turn])),
    });
    if (stage.errors.length) return { project: null, errors: stage.errors };
    input.scene = stage.scene;
  }

  if (shared?.track) {
    let unfit = scenes.find((item) => item.parent || entries[item.scene.id].narrationMode !== 'text');
    if (unfit) {
      let message = 'a tour on a @track has no detail branches and no narration of its own';
      return { project: null, errors: [{ file: unfit.file, line: unfit.scene.heading, message }] };
    }
    let compiledTrack = compileTrack({
      root,
      show: shared,
      lines: scenes.map((item, index) => ({
        id: item.scene.id,
        text: narrations[index].turn.text,
        file: item.file,
        line: item.scene.heading,
      })),
      locale,
    });
    if (compiledTrack.errors.length) return { project: null, errors: compiledTrack.errors };
    input.track = compiledTrack.track;
    Object.assign(timings, input.track.turns);
    for (let [id, turn] of Object.entries(input.track.turns)) entries[id].durationMilliseconds = turn.durationMs;
  }

  if (computeCellHashes) {
    let hashes = computeCellHashes(input);
    for (let [id, entry] of Object.entries(entries)) {
      if (entry.media) {
        entry.media.sourceNarrationCellHash = hashes.get(`${idPrefix}:narration:${id}`) || '';
      }
    }
  }
  if (validateProject) validateProject(input);
  return { project: input, errors, timings, cellSources };
}

function resolveSceneNarrationMode(frontmatter, scene, { defaultNarrationMode, requireAudio }) {
  let declared = frontmatter.narration || '';
  if (declared && !SHOWMD_V1_NARRATION_MODES.includes(declared)) {
    throw new CompileError(`unknown narration mode "${declared}" (expected ${SHOWMD_V1_NARRATION_MODES.join(', ')})`);
  }
  let hasAudioRef = Boolean(scene.audio || scene.align);
  if ((declared === 'text' || declared === 'tts') && hasAudioRef) {
    throw new CompileError(`narration: ${declared} cannot be combined with @audio or @align`);
  }
  if (hasAudioRef || requireAudio || declared === 'audio') {
    if (!scene.audio || !scene.align) throw new CompileError('scene needs @audio and @align');
    return 'audio';
  }
  return declared || (SHOWMD_V1_NARRATION_MODES.includes(defaultNarrationMode) ? defaultNarrationMode : 'text');
}

function sceneEntry(item, media, estimated, mode) {
  let { frontmatter, parent, main, scene } = item;
  let isBranch = Boolean(parent);
  let chat = { text: frontmatter.chat ?? '' };
  if (!chat.text) throw new CompileError('frontmatter needs chat:');
  if (!isBranch && main.details) {
    if (!frontmatter.actionLabel) throw new CompileError('a scene with details.show.md needs actionLabel:');
    chat.actionLabel = frontmatter.actionLabel;
  }
  let authoredText = scene.words.map((word) => word.text).join(' ');
  let baseEntry = {
    branchId: !isBranch && main.details ? main.details.id : null,
    chat: Object.fromEntries(Object.entries(chat).sort(([a], [b]) => a.localeCompare(b))),
    media: media
      ? {
          durationMilliseconds: media.durationMs,
          sourceAlignedSequenceHash: media.alignedSequenceHash,
          sourceAlignmentFileHash: media.alignmentFileHash,
          sourceNarrationCellHash: '',
          sourceTimelineHash: media.timelineHash,
          wavHash: media.wavHash,
        }
      : null,
    period: isBranch ? null : frontmatter.period ?? null,
    projectId: isBranch ? null : frontmatter.projectId ?? null,
    return: isBranch
      ? {
          anchor: `short.after.${scene.id.replace(/-details$/u, '')}`,
          replayCompletedSpeech: false,
          resume: 'paused',
        }
      : null,
    subtitle: authoredText || media?.subtitle || '',
    title: isBranch ? null : frontmatter.title ?? null,
  };
  if (!media) {
    baseEntry.durationMilliseconds = estimated.durationMs;
    baseEntry.narrationMode = mode;
  }
  return baseEntry;
}

function compileScene(item, fail, media, estimated, ctx) {
  let { scene, frontmatter } = item;
  let id = scene.id;
  let text = scene.words.map((word) => word.text).join(' ');
  let offsets = [];
  let cursor = 0;
  for (let word of scene.words) {
    offsets.push(cursor);
    cursor += word.text.length + 1;
  }
  let narration = {
    dependsOn: [],
    id: `${ctx.idPrefix}:narration:${id}`,
    kind: 'narration',
    layerId: ctx.layers.narration,
    turn: {
      claims: [],
      dialogueAct: frontmatter.act ?? 'explain',
      id,
      // A scene can name its own performer (`persona` in its front matter), for tours with two hosts.
      persona: frontmatter.persona ?? ctx.persona,
      // The performer's emotion while it says the scene; an avatar shows it on its face and hands.
      ...(frontmatter.mood ? { mood: frontmatter.mood } : {}),
      // One of the performer's own gestures (`gestures.custom` of its avatar), played as the line starts; an avatar
      // without it plays nothing.
      ...(frontmatter.gesture ? { gesture: frontmatter.gesture } : {}),
      ...(item.parent ? { replyTo: item.parent } : {}),
      sourceRefs: [],
      text,
    },
    turnId: id,
  };

  let cues = [];
  let directives = {};
  let sources = {};
  let setupIds = [];
  let navigationId = null;
  let index = 0;
  let anchors = [...scene.anchors].sort((a, b) => a.wordIndex - b.wordIndex || a.line - b.line);
  let setupCount = anchors.filter((anchor) => anchor.wordIndex === 0).length;
  if (setupCount !== 1) {
    fail(scene.heading, `scene needs exactly one command before its first word (found ${setupCount})`);
  }
  let wordStartMs = media
    ? alignNarrationWords(scene.words, media.words, ctx.locale).startMs
    : estimated.words.map((word) => word.startMs);
  let waitPolicy = frontmatter.speechWait || ctx.defaultSpeechWait;
  // `setupWait: none`: the scene's first command plays with its first word instead of holding the narration until
  // it is done, for scenes that stay on the screen the previous one set up (a dialog).
  if (frontmatter.setupWait && frontmatter.setupWait !== 'none') {
    fail(scene.heading, `setupWait must be "none" (got "${frontmatter.setupWait}")`);
  }
  let setupHolds = frontmatter.setupWait !== 'none';
  let waits = [];
  for (let anchor of anchors) {
    index += 1;
    let cellId = `${ctx.idPrefix}:cue:${id}.${String(index).padStart(2, '0')}`;
    let built;
    try {
      built = buildCue(anchor, cellId, {
        id,
        text,
        words: scene.words,
        offsets,
        navigationId: navigationId ?? setupIds[0] ?? null,
        layers: ctx.layers,
        waitPolicy,
        setupHolds,
        timing: ctx.timing,
      });
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      fail(anchor.line, error.message);
      continue;
    }
    cues.push(...built.cells);
    directives[cellId] = { policy: anchor.policy ?? 'required', refinements: built.refinements };
    sources[cellId] = { file: item.file, line: anchor.line };
    if (built.setup && setupHolds) setupIds.push(cellId);
    if (built.navigates) navigationId = cellId;
    if (built.waits) waits.push({ cellId, scroll: built.cells[0], atMs: wordStartMs[anchor.wordIndex] });
  }
  return {
    narration,
    cues,
    directives,
    sources,
    clips: media ? speechRanges(id, media, setupIds, waits, ctx) : [],
  };
}

function speechRanges(id, media, setupIds, waits, ctx) {
  let boundaries = [];
  for (let wait of waits) {
    let last = boundaries.at(-1);
    if (last && last.atMs === wait.atMs) last.cues.push(wait);
    else boundaries.push({ atMs: wait.atMs, cues: [wait] });
  }
  let clips = [];
  let startMs = 0;
  let after = setupIds.map((cellId) => ({ barrier: 'settled', cellId }));
  let range = (endMs) => {
    let clip = {
      audio: { assetId: `${ctx.idPrefix}:audio:${id}`, sourceInMs: startMs, sourceOutMs: endMs },
      dependsOn: after,
      id: `${ctx.idPrefix}:audio-clip:${id}:${String(clips.length + 1).padStart(2, '0')}`,
      kind: 'audio-clip',
      layerId: ctx.layers.audio,
      timing: { at: { anchor: 'turn-start', offsetMs: startMs } },
      turnId: id,
    };
    clips.push(clip);
    return clip;
  };
  for (let boundary of boundaries) {
    if (boundary.atMs <= startMs || boundary.atMs >= media.durationMs) {
      throw new CompileError(`speech range at ${boundary.atMs} ms is outside the clip or not after the previous one`);
    }
    let clip = range(boundary.atMs);
    for (let wait of boundary.cues) wait.scroll.dependsOn = [{ barrier: 'ended', cellId: clip.id }];
    startMs = boundary.atMs;
    after = boundary.cues.map(({ cellId }) => ({ barrier: 'settled', cellId }));
  }
  range(media.durationMs);
  return clips;
}

function buildCue(anchor, cellId, scene) {
  let { options } = anchor;
  let refinements = {};
  let annotation = {};
  let until = null;
  let untilScene = null;
  for (let [key, value] of Object.entries(options)) {
    if (key === 'wait') {
      if (value !== 'no' && value !== 'yes') throw new CompileError(`unknown wait:${value} (expected yes or no)`);
      continue;
    }
    if (key === 'until') {
      // A click holds until a named scene starts.
      if (anchor.intent === 'do' && !UNTIL[value]) {
        untilScene = value;
        continue;
      }
      if (!UNTIL[value]) throw new CompileError(`unknown until:${value}`);
      until = UNTIL[value];
      continue;
    }
    if (anchor.intent === 'mark' && ANNOTATION_OPTIONS.has(key)) {
      annotation[key] = value;
      continue;
    }
    if (anchor.intent === 'select' && key === 'text') {
      refinements.occurrence = 1;
      refinements.quote = value;
      continue;
    }
    let reader = OPTION_READERS[key];
    let pair = reader?.(value);
    if (!pair) throw new CompileError(`@${anchor.intent} does not take ${key}:${value}`);
    refinements[pair[0]] = pair[1];
  }

  let visible = visibleCue(anchor, annotation, scene.layers);
  if (untilScene) visible.cue.interaction.until = untilScene;
  let setup = anchor.wordIndex === 0;
  let base = { targetId: anchor.target };
  if (setup && scene.setupHolds !== false) {
    let gesture = scene.timing.setupGestureMs[visible.timingKey];
    return {
      setup: true,
      navigates: visible.navigates,
      refinements,
      cells: [{
        cue: { ...visible.cue, ...base },
        dependsOn: [],
        id: cellId,
        kind: 'cue',
        layerId: visible.layerId,
        timing: {
          at: { anchor: 'turn-start', offsetMs: 0 },
          gestureDurationMs: gesture,
          leadMs: gesture + scene.timing.setupMarginMs,
          settleBy: 'anchor',
          until,
        },
        turnId: scene.id,
      }],
    };
  }

  let at = setup ? { anchor: 'turn-start', offsetMs: 0 } : speechAnchor(anchor, scene);
  let timing = { ...scene.timing.speech[visible.timingKey] };
  let markerGesture = scene.timing.markerGestureMs[visible.cue.annotation?.marker];
  if (markerGesture) {
    timing.gestureDurationMs = markerGesture;
    timing.leadMs = markerGesture + scene.timing.markerSettleMs;
  }
  if (Array.isArray(refinements.frames) && refinements.frameHoldMs) {
    timing.gestureDurationMs = refinements.frames.length
      * (refinements.frameHoldMs + scene.timing.montageFrameTravelMs);
  }
  let scrollId = `${cellId}:scroll`;
  let scroll = {
    cue: { interaction: { reversible: false, type: 'scroll' }, kind: 'interaction', ...base },
    dependsOn: scene.navigationId ? [{ barrier: 'settled', cellId: scene.navigationId }] : [],
    id: scrollId,
    kind: 'cue',
    layerId: scene.layers.interaction,
    timing: {
      at,
      gestureDurationMs: scene.timing.scroll.gestureDurationMs,
      leadMs: timing.leadMs + scene.timing.scroll.leadBeforeGestureMs,
      settleBy: 'none',
      until: null,
    },
    turnId: scene.id,
  };
  if (setup) {
    // A first command that does not hold the narration starts with the turn and, like one that does, needs no
    // scroll of its own.
    return {
      setup: true,
      navigates: visible.navigates,
      waits: false,
      refinements,
      cells: [{
        cue: { ...visible.cue, ...base },
        dependsOn: [],
        id: cellId,
        kind: 'cue',
        layerId: visible.layerId,
        timing: { at, gestureDurationMs: timing.gestureDurationMs, leadMs: 0, settleBy: 'none', until },
        turnId: scene.id,
      }],
    };
  }
  let waits = options.wait === 'yes'
    ? true
    : options.wait === 'no'
      ? false
      : scene.waitPolicy === 'all';
  return {
    setup: false,
    navigates: visible.navigates,
    waits,
    refinements,
    cells: [scroll, {
      cue: { ...visible.cue, ...base },
      dependsOn: [{ barrier: 'settled', cellId: scrollId }],
      id: cellId,
      kind: 'cue',
      layerId: visible.layerId,
      timing: { at, gestureDurationMs: timing.gestureDurationMs, leadMs: timing.leadMs, settleBy: 'none', until },
      turnId: scene.id,
    }],
  };
}

function interaction(type) {
  return { interaction: { reversible: false, type }, kind: 'interaction' };
}

function visibleCue(anchor, annotation, layers) {
  switch (anchor.intent) {
    case 'go':
      return { cue: interaction('navigate'), layerId: layers.interaction, timingKey: 'navigate', navigates: true };
    case 'show':
      return { cue: { focus: { mode: 'frame' }, kind: 'focus' }, layerId: layers.focus, timingKey: 'focus' };
    case 'select':
      return { cue: interaction('select'), layerId: layers.interaction, timingKey: 'select' };
    case 'do':
    case 'media':
      return { cue: interaction('click'), layerId: layers.interaction, timingKey: 'click' };
    case 'mark': {
      let marker = anchor.argument === 'as:underline' ? 'underline' : annotation.marker;
      if (marker !== undefined && !MARKERS.has(marker)) throw new CompileError(`unknown marker:${marker}`);
      let payload = {
        intent: annotation.intent ?? (marker === 'arrow' ? 'pointer' : 'emphasize'),
        ...(marker ? { marker } : {}),
        ...(annotation.label ? { label: annotation.label } : {}),
        ...(annotation.series ? { series: annotation.series } : {}),
        ...(annotation.text ? { occurrence: 1, quote: annotation.text } : {}),
      };
      return { cue: { annotation: payload, kind: 'annotation' }, layerId: layers.annotation, timingKey: 'annotation' };
    }
    default:
      throw new CompileError(`@${anchor.intent} has no compiled form`);
  }
}

function speechAnchor(anchor, scene) {
  let { words, text, offsets, timing } = scene;
  let end = anchor.endWordIndex ?? Math.min(words.length, anchor.wordIndex + timing.quoteWords);
  let picked = [];
  for (let index = anchor.wordIndex; index < end; index += 1) {
    picked.push(words[index].text);
    if (anchor.endWordIndex === null && SENTENCE_END_RE.test(words[index].text)) break;
  }
  let quote = picked.join(' ').replace(TRAILING_PUNCTUATION_RE, '').replace(LEADING_PUNCTUATION_RE, '');
  if (!quote) throw new CompileError(`@${anchor.intent} anchor word has no text`);
  let start = offsets[anchor.wordIndex] + (picked.join(' ').length - picked.join(' ')
    .replace(LEADING_PUNCTUATION_RE, '').length);
  let occurrence = 0;
  let from = 0;
  for (;;) {
    let found = text.indexOf(quote, from);
    if (found < 0 || found > start) break;
    occurrence += 1;
    from = found + Math.max(1, quote.length);
  }
  if (occurrence < 1) throw new CompileError(`@${anchor.intent} anchor "${quote}" is not found in the narration`);
  return { anchor: 'speech', edge: 'start', occurrence, offsetMs: 0, quote, wordIndex: anchor.wordIndex };
}
