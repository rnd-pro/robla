import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import process from 'node:process';

import {
  DEFAULT_OPENROUTER_ASR_MODEL,
  alignClipWithOpenRouter,
  buildAlignedSequence,
  estimateNarrationTimings,
  readAlignedWords,
} from '../../src/align.js';
import { formatSrt, formatWebVtt } from '../../src/captions.js';
import { readShowCatalog } from '../../src/catalog.js';
import { checkShowCatalog } from '../../src/check.js';
import { compileShowCatalog } from '../../src/compile.js';
import { SUPPORTED_AUDIO_EXTENSIONS, buildAudioManifest } from '../../src/manifest.js';
import { parseShowMdV1 } from '../../src/parser.js';
import { checkSceneFolder } from '../../src/production/scene-check.js';
import { analyzeTourRhythm, formatRhythmReport } from '../../src/rhythm.js';
import { formatScrollReport, watchTourScroll } from '../../src/rhythm-live.js';
import { scaffoldStarterTour } from './starter.js';

/**
 * The file findings of the stage scene each show.md names with `@scene` (its document and the tour's cast and turns
 * are checked by the compiler): hard ones as check errors, the rest as notes.
 */
function stageSceneFindings(catalogDir, locale) {
  let errors = [];
  let notes = [];
  for (let [showLocale, show] of Object.entries(readShowCatalog(catalogDir).shows)) {
    if (!show.scene || (locale && showLocale !== locale)) continue;
    let file = resolve(catalogDir, dirname(show.file), show.scene);
    if (!existsSync(file)) continue;
    for (let finding of checkSceneFolder(dirname(file)).findings) {
      let entry = {
        file: show.file,
        line: 1,
        message: `@scene ${finding.severity} ${finding.id}: ${finding.message}`,
      };
      (finding.severity === 'hard' ? errors : notes).push(entry);
    }
  }
  return {
    errors,
    notes,
  };
}

function resolveCatalogLocale(catalogDir, requestedLocale) {
  let catalog = readShowCatalog(catalogDir);
  let locales = [...new Set(catalog.scenes.map((scene) => scene.locale))].sort();
  if (requestedLocale) return { locale: requestedLocale, locales };
  if (locales.length === 1) return { locale: locales[0], locales };
  if (locales.length === 0) return { locale: 'en', locales };
  return { locale: '', locales };
}

function buildManifestFromDir(releaseDir, { voiceId, locale, catalogDir, outPath }) {
  let clipsDir = join(releaseDir, 'clips');
  let alignedDir = join(releaseDir, 'aligned');
  if (!existsSync(clipsDir) || !existsSync(alignedDir)) {
    throw new Error(`Release directory must contain clips/ and aligned/ subdirectories: ${releaseDir}`);
  }
  let speechById = new Map();
  let kindById = new Map();
  if (catalogDir) {
    let catalog = readShowCatalog(resolve(catalogDir));
    for (let entry of catalog.scenes) {
      if (entry.locale !== locale) continue;
      speechById.set(entry.scene.id, entry.scene.words.map((word) => word.text).join(' '));
      kindById.set(entry.scene.id, 'short');
      if (entry.details) {
        speechById.set(entry.details.id, entry.details.words.map((word) => word.text).join(' '));
        kindById.set(entry.details.id, 'detail');
      }
    }
  }

  let clipFiles = readdirSync(clipsDir)
    .filter((name) => SUPPORTED_AUDIO_EXTENSIONS.includes(extname(name).toLowerCase()))
    .sort();
  if (!clipFiles.length) {
    throw new Error(`No audio clips (${SUPPORTED_AUDIO_EXTENSIONS.join(', ')}) found in ${clipsDir}`);
  }

  let alignedFiles = readdirSync(alignedDir).filter((name) => name.endsWith('.json')).sort();
  let clips = clipFiles.map((fileName) => {
    let ext = extname(fileName);
    let stem = basename(fileName, ext);
    let baseStem = stem.replace(/-[a-f0-9]{12,64}$/u, '');
    let sceneId = baseStem.replace(/^\d+-(?:short-|detail-)?/u, '');
    let alignedName = alignedFiles.find((name) => basename(name, '.json') === baseStem)
      || alignedFiles.find((name) => basename(name, '.json').endsWith(`-${sceneId}`))
      || alignedFiles.find((name) => basename(name, '.json') === sceneId);
    if (!alignedName) {
      throw new Error(`No matching aligned JSON in ${alignedDir} for clip "${fileName}"`);
    }
    let alignedPath = join(alignedDir, alignedName);
    let aligned = JSON.parse(readFileSync(alignedPath, 'utf8'));
    let fallbackSpeech = (aligned.turns || []).map((turn) => turn.transcript || '').join(' ').trim();
    let kind = kindById.get(sceneId) || (stem.includes('-detail-') || sceneId.endsWith('-details') ? 'detail' : 'short');
    return {
      id: sceneId,
      kind,
      speech: speechById.get(sceneId) || fallbackSpeech,
      audioPath: join(clipsDir, fileName),
      deliveryFile: `clips/${fileName}`,
      alignedPath,
      alignedSequenceFile: `aligned/${alignedName}`,
    };
  });

  let result = buildAudioManifest({ voiceId, locale, clips });
  let targetFile = outPath ? resolve(outPath) : join(releaseDir, 'manifest.json');
  mkdirSync(dirname(targetFile), { recursive: true });
  writeFileSync(targetFile, result.manifestJson);
  return { targetFile, clips: clips.length, selector: result.selector };
}

function readCaptionWordsFromFile(inputPath) {
  if (inputPath.endsWith('.json')) {
    let aligned = readAlignedWords(inputPath);
    if (!aligned) throw new Error(`File is not a valid aligned-sequence JSON: ${inputPath}`);
    return aligned.words;
  }
  let source = readFileSync(inputPath, 'utf8');
  let parsed = parseShowMdV1(source);
  if (!parsed.scene) {
    let first = parsed.errors[0]?.message || 'invalid ShowMD v1 scene';
    throw new Error(`${inputPath}: ${first}`);
  }
  if (parsed.scene.align) {
    let alignPath = resolve(dirname(inputPath), parsed.scene.align.path);
    let aligned = readAlignedWords(alignPath);
    if (!aligned) throw new Error(`Invalid @align JSON referenced by ${inputPath}: ${alignPath}`);
    return aligned.words;
  }
  return estimateNarrationTimings(parsed.scene.words).words;
}

export const TOUR_COMMANDS = {
  init(positionals, flags) {
    let targetDir = resolve(positionals[0] || '.');
    let result = scaffoldStarterTour(targetDir, {
      mode: flags['--mode'] || 'text',
      locale: flags['--locale'] || 'en',
      id: flags['--id'] || 'welcome',
      force: Boolean(flags['--force']),
    });
    let lines = [
      `robla init OK (${result.mode} mode): created starter catalog in ${result.targetDir}`,
      `  scene:    ${result.sceneFile}`,
    ];
    if (result.manifestFile) lines.push(`  manifest: ${result.manifestFile}`);
    lines.push(
      '',
      'Next steps:',
      `  robla check "${result.scenesDir}"`,
      `  robla rhythm "${result.scenesDir}" --locale ${result.locale} --strict`,
      `  robla compile "${result.scenesDir}" --locale ${result.locale}`,
      '',
    );
    process.stdout.write(lines.join('\n'));
    return;
  },

  inspect(positionals) {
    let dir = resolve(positionals[0] || '.');
    if (!existsSync(dir)) {
      process.stderr.write(`Catalog directory not found: ${dir}\n`);
      process.exitCode = 1;
      return;
    }
    let catalog = readShowCatalog(dir);
    let locales = [...new Set(catalog.scenes.map((scene) => scene.locale))].sort();
    process.stdout.write(`${JSON.stringify({
      locales,
      scenes: catalog.scenes.map((scene) => ({
        locale: scene.locale,
        order: scene.order,
        id: scene.id,
        narration: scene.scene.audio ? 'audio' : (scene.frontmatter.narration || 'text'),
        mainFile: scene.mainFile,
        detailsFile: scene.detailsFile,
        words: scene.scene.words.length,
        cues: scene.scene.anchors.length,
      })),
      skipped: catalog.skipped,
      errors: catalog.errors,
    }, null, 2)}\n`);
    if (catalog.errors.length) process.exitCode = 1;
    return;
  },

  check(positionals, flags) {
    let dir = resolve(positionals[0] || '.');
    let checked = checkShowCatalog(dir, {
      locale: flags['--locale'] || '',
      requireAudio: Boolean(flags['--require-audio']),
    });
    let stage = stageSceneFindings(dir, flags['--locale'] || '');
    let result = {
      ...checked,
      errors: [
        ...checked.errors,
        ...stage.errors,
      ],
      notes: stage.notes,
    };
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (let error of result.errors) {
        process.stderr.write(`${error.file}:${error.line}: ${error.message}\n`);
      }
      for (let note of result.notes) {
        process.stdout.write(`${note.file}:${note.line}: ${note.message}\n`);
      }
      if (result.errors.length > 0) {
        process.stderr.write(
          `robla check FAILED: ${result.errors.length} errors across ${result.files} files\n`,
        );
      } else {
        process.stdout.write(`robla check OK: ${result.files} files, ${result.cues} cues\n`);
      }
    }
    if (result.errors.length > 0) process.exitCode = 1;
    return;
  },

  async rhythm(positionals, flags) {
    let dir = resolve(positionals[0] || '.');
    if (!existsSync(dir)) {
      process.stderr.write(`Catalog directory not found: ${dir}\n`);
      process.exitCode = 1;
      return;
    }
    let { locale, locales } = resolveCatalogLocale(dir, flags['--locale'] || '');
    if (!locale && locales.length > 1) {
      process.stderr.write(
        `Multiple locales found (${locales.join(', ')}). Specify --locale <locale>.\n`,
      );
      process.exitCode = 1;
      return;
    }
    let report = analyzeTourRhythm({ root: dir, locale });
    let motion = null;
    if (flags['--page']) {
      let [width, height] = (flags['--viewport'] || '1280x720').split('x').map(Number);
      if (!width || !height) throw new Error('--viewport takes <width>x<height>, for example 1280x720');
      motion = await watchTourScroll({ page: flags['--page'], width, height, chrome: flags['--chrome'] });
    }
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify(motion ? { ...report, motion } : report, null, 2)}\n`);
    } else {
      process.stdout.write(formatRhythmReport(report));
      if (motion) process.stdout.write(formatScrollReport(motion));
    }
    if (flags['--strict'] && (report.hints.some((hint) => hint.level === 'important') || motion?.faults.length)) {
      process.exitCode = 1;
    }
    return;
  },

  compile(positionals, flags) {
    let dir = resolve(positionals[0] || '.');
    if (!existsSync(dir)) {
      process.stderr.write(`Catalog directory not found: ${dir}\n`);
      process.exitCode = 1;
      return;
    }
    let { locale, locales } = resolveCatalogLocale(dir, flags['--locale'] || '');
    if (!locale) {
      process.stderr.write(
        `Multiple locales found (${locales.join(', ')}). Specify --locale <locale>.\n`,
      );
      process.exitCode = 1;
      return;
    }
    let speechWait = flags['--speech-wait'] || 'explicit';
    if (speechWait !== 'explicit' && speechWait !== 'all') {
      process.stderr.write(`Invalid --speech-wait "${speechWait}" (expected "explicit" or "all").\n`);
      process.exitCode = 1;
      return;
    }
    let show = {};
    if (flags['--id']) show.id = flags['--id'];
    if (flags['--prefix']) show.prefix = flags['--prefix'];
    if (flags['--title']) show.title = flags['--title'];
    let compiled = compileShowCatalog({
      root: dir,
      locale,
      show,
      defaultSpeechWait: speechWait,
      requireAudio: Boolean(flags['--require-audio']),
    });
    if (compiled.errors.length) {
      for (let error of compiled.errors) {
        process.stderr.write(`${error.file}:${error.line}: ${error.message}\n`);
      }
      process.exitCode = 1;
      return;
    }
    let output = `${JSON.stringify(compiled.project, null, 2)}\n`;
    if (flags['--out']) {
      let outPath = resolve(flags['--out']);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, output);
      process.stdout.write(
        `robla compile OK: ${compiled.project.cells.length} cells (${locale}) -> ${outPath}\n`,
      );
    } else {
      process.stdout.write(output);
    }
    return;
  },

  async align(positionals, flags) {
    let rawAudio = positionals[0] || '';
    let rawOut = flags['--out'] || '';
    if (!rawAudio || !rawOut) {
      process.stderr.write('robla align requires <audioFile> and --out <alignedJsonPath>\n');
      process.exitCode = 1;
      return;
    }
    let audioPath = resolve(rawAudio);
    let outPath = resolve(rawOut);
    let language = flags['--lang'] || 'en';
    let speaker = flags['--speaker'] || 'default';
    let model = flags['--model'] || DEFAULT_OPENROUTER_ASR_MODEL;
    let apiKey = process.env.OPENROUTER_API_KEY || '';
    let result = await alignClipWithOpenRouter({ audioPath, apiKey, language, model });
    let audioBytes = readFileSync(audioPath);
    let sequence = buildAlignedSequence({
      audioBytes,
      durationMs: result.durationMs,
      locale: language,
      speaker,
      transcript: result.text,
      words: result.words,
    });
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(sequence, null, 2)}\n`);
    process.stdout.write(`robla align OK: ${result.words.length} words, ${result.durationMs} ms -> ${outPath}\n`);
    return;
  },

  manifest(positionals, flags) {
    let rawDir = positionals[0] || '';
    let voiceId = flags['--voice'] || '';
    let locale = flags['--locale'] || '';
    if (!rawDir || !voiceId || !locale) {
      process.stderr.write('robla manifest requires <releaseDir>, --voice <id>, and --locale <locale>\n');
      process.exitCode = 1;
      return;
    }
    let result = buildManifestFromDir(resolve(rawDir), {
      voiceId,
      locale,
      catalogDir: flags['--catalog'] || '',
      outPath: flags['--out'] || '',
    });
    process.stdout.write(
      `robla manifest OK: ${result.clips} clips (${result.selector.revision.slice(0, 12)}) -> ${result.targetFile}\n`,
    );
    return;
  },

  export(positionals, flags) {
    let rawInput = positionals[0] || '';
    if (!rawInput) {
      process.stderr.write('robla export requires <alignedJsonOrShowMd>\n');
      process.exitCode = 1;
      return;
    }
    let format = (flags['--format'] || 'vtt').toLowerCase();
    if (format !== 'vtt' && format !== 'srt') {
      process.stderr.write(`Invalid --format "${format}" (expected "vtt" or "srt").\n`);
      process.exitCode = 1;
      return;
    }
    let inputPath = resolve(rawInput);
    if (!existsSync(inputPath)) {
      process.stderr.write(`Input file not found: ${inputPath}\n`);
      process.exitCode = 1;
      return;
    }
    let words = readCaptionWordsFromFile(inputPath);
    let rendered = format === 'srt' ? formatSrt(words) : formatWebVtt(words);
    if (flags['--out']) {
      let outPath = resolve(flags['--out']);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, rendered);
      process.stdout.write(`robla export OK (${format}) -> ${outPath}\n`);
    } else {
      process.stdout.write(rendered);
    }
    return;
  },
};
