#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_OPENROUTER_ASR_MODEL,
  alignClipWithOpenRouter,
  buildAlignedSequence,
  estimateNarrationTimings,
  readAlignedWords,
} from '../src/align.js';
import { formatSrt, formatWebVtt } from '../src/captions.js';
import { checkAvatar } from '../src/avatar/check.js';
import { packAvatar, readSkin } from '../src/avatar/pack.js';
import { createProductionCommands } from '../src/production/commands.js';
import { checkOverrides } from '../src/production/overrides.js';
import { encodePng } from '../src/avatar/png.js';
import { readShowCatalog } from '../src/catalog.js';
import { checkShowCatalog } from '../src/check.js';
import { compileShowCatalog } from '../src/compile.js';
import { sha256Hex } from '../src/hash.js';
import { SUPPORTED_AUDIO_EXTENSIONS, buildAudioManifest } from '../src/manifest.js';
import { SHOWMD_V1_NARRATION_MODES, parseShowMdV1 } from '../src/parser.js';
import { analyzeTourRhythm, formatRhythmReport } from '../src/rhythm.js';
import { formatScrollReport, watchTourScroll } from '../src/rhythm-live.js';

const PACKAGE_JSON_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
const VALUE_FLAGS = new Set([
  '--at',
  '--port',
  '--sheets',
  '--preset',
  '--stage',
  '--kind',
  '--page',
  '--viewport',
  '--chrome',
  '--locale',
  '--out',
  '--lang',
  '--speaker',
  '--model',
  '--id',
  '--title',
  '--prefix',
  '--speech-wait',
  '--mode',
  '--format',
  '--voice',
  '--catalog',
  '--scale',
]);
const BOOL_FLAGS = new Set([
  '--json',
  '--strict',
  '--force',
  '--require-audio',
  '--help',
  '-h',
  '--version',
  '-v',
]);
const DEFAULT_LANG_TAGS = Object.freeze({
  en: 'en-US',
  ru: 'ru-RU',
  es: 'es-ES',
  de: 'de-DE',
  fr: 'fr-FR',
  pt: 'pt-BR',
  ja: 'ja-JP',
  zh: 'zh-CN',
});

function readPackageVersion() {
  try {
    let pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function parseCliArgs(rawArgs) {
  let positionals = [];
  let flags = {};
  for (let i = 0; i < rawArgs.length; i += 1) {
    let token = rawArgs[i];
    if (token === '--') {
      positionals.push(...rawArgs.slice(i + 1));
      break;
    }
    if (BOOL_FLAGS.has(token)) {
      flags[token] = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      let next = rawArgs[i + 1];
      if (next === undefined || next.startsWith('-')) {
        throw new Error(`Option ${token} requires a value.`);
      }
      flags[token] = next;
      i += 1;
      continue;
    }
    if (token.startsWith('--') && token.includes('=')) {
      let eq = token.indexOf('=');
      let name = token.slice(0, eq);
      let value = token.slice(eq + 1);
      if (VALUE_FLAGS.has(name)) {
        flags[name] = value;
        continue;
      }
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown option "${token}". Run "robla --help".`);
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

function printHelp() {
  process.stdout.write([
    `robla v${readPackageVersion()} — standalone ShowMD v1 guided tour toolchain`,
    '',
    'Usage: robla <command> [options]',
    '',
    'Commands:',
    '  init [targetDir] [--mode text|tts|audio] [--locale en] [--id welcome] [--force]',
    '                                        Scaffold a starter ShowMD catalog (default mode: text)',
    '  inspect <catalogDir>                  List scenes, locales, and skipped folders in a catalog',
    '  check <catalogDir> [--locale <loc>] [--require-audio] [--json]',
    '                                        Validate ShowMD v1 syntax, targets, manifests, and timing windows',
    '  rhythm <catalogDir> [--locale <loc>] [--json] [--strict]',
    '         [--page <url>] [--viewport 1280x720] [--chrome <path>]',
    '                                        Print static tour rhythm report; --page also plays the tour of that',
    '                                        page in headless Chrome and reports scroll jumps and bounces',
    '                                        (--strict fails on [important])',
    '  compile <catalogDir> [--locale <loc>] [--out <file>] [--require-audio]',
    '          [--id <id>] [--title <title>] [--prefix <prefix>] [--speech-wait explicit|all]',
    '                                        Compile a ShowMD catalog to presentation project JSON',
    '  align <audioFile> --out <file> [--lang en] [--speaker default] [--model <id>]',
    '                                        Transcribe an audio clip via OpenRouter and write aligned JSON',
    '  manifest <releaseDir> --voice <id> --locale <loc> [--catalog <scenesDir>] [--out <file>]',
    '                                        Build a content-addressed manifest.json from clips/ and aligned/',
    '  export <alignedJsonOrShowMd> [--format vtt|srt] [--out <file>]',
    '                                        Export WebVTT or SRT subtitles from aligned JSON or a .show.md scene',
    '  avatar-pack <rig.json> <skinDir> --out <dir> [--scale 1]',
    '                                        Pack full-canvas layer PNGs (<layer>.png, <layer>@<frame>.png) onto a rig:',
    '                                        writes avatar.json and atlas.png with silhouette meshes',
    '  avatar-check <avatar.json> [--json]   Report engine inputs the avatar drops, flat head turns and states',
    '                                        without a face of their own (exit 1 while any remain)',
    '  avatar-overrides <avatar.json> [overrides.json] [--out <merged.json>] [--json]',
    '                                        Check overrides (default: overrides.json next to the avatar) against the',
    '                                        avatar hash and the tuning bounds, report the findings they add, and write',
    '                                        the merged avatar with --out (exit 1 when refused)',
    '  avatar-workspace <characterDir> [--id <id>] [--preset <id>] [--sheets <slot,...>] [--at <iso>] [--json]',
    '                                        Build or refresh avatar.workspace.json: passports for the master, candidates',
    '                                        and layers, stale variants and suggested next actions; --sheets names',
    '                                        sprite-sheet slots, which are not registered or held to the canvas',
    '  avatar-editor <characterDir> [--port <n>]',
    '                                        Serve the production editor of a character workspace on 127.0.0.1: one',
    '                                        writer per folder, with WebMCP tools for agents',
    '  avatar-catalog [words...] [--stage S1..S8] [--kind trait|preset|effect|check|recipe] [--json]',
    '                                        Search the production catalog of traits, presets, effects, checks and recipes',
    '',
    'Global options:',
    '  -h, --help                            Show this help message',
    '  -v, --version                         Show package version',
    '',
  ].join('\n'));
}

function formatAvatarReport({ inputs, depths, moods, features, problems }) {
  let share = (motion) => `${(motion * 100).toFixed(1)}%`;
  return [
    'inputs (farthest motion as a share of the canvas height, + layers that swap or fade):',
    ...inputs.map((input) => `  ${input.id.padEnd(12)} ${input.status.padEnd(8)} ${share(input.motion)} +${input.swapped}`),
    ...depths.map((turn) => `depths of ${turn.id}: ${turn.depths} across ${turn.layers} moving layers`),
    `state faces against idle: ${moods.map((mood) => `${mood.state} ${share(mood.motion)} +${mood.swapped}`).join(', ')}`,
    `mouth positions ${features.mouthShapes}, physics chains ${features.physics}, inner parallax layers ${features.parallax}, `
      + `clipped layers ${features.clipped}`,
    problems.length ? `robla avatar-check: ${problems.length} problem(s)` : 'robla avatar-check OK',
    ...problems.map((problem) => `  - ${problem}`),
    '',
  ].join('\n');
}

function resolveCatalogLocale(catalogDir, requestedLocale) {
  let catalog = readShowCatalog(catalogDir);
  let locales = [...new Set(catalog.scenes.map((scene) => scene.locale))].sort();
  if (requestedLocale) return { locale: requestedLocale, locales };
  if (locales.length === 1) return { locale: locales[0], locales };
  if (locales.length === 0) return { locale: 'en', locales };
  return { locale: '', locales };
}

function scaffoldStarterTour(targetDir, { mode = 'text', locale = 'en', id = 'welcome', force = false }) {
  if (!SHOWMD_V1_NARRATION_MODES.includes(mode)) {
    throw new Error(`Invalid --mode "${mode}" (expected ${SHOWMD_V1_NARRATION_MODES.join(', ')}).`);
  }
  let safeLocale = String(locale).toLowerCase().replace(/[^a-z]/gu, '') || 'en';
  let safeId = String(id).toLowerCase().replace(/[^a-z0-9-]/gu, '-') || 'welcome';
  let langTag = DEFAULT_LANG_TAGS[safeLocale] || `${safeLocale}-${safeLocale.toUpperCase()}`;

  let sceneDir = join(targetDir, 'scenes', safeLocale, `010-${safeId}`);
  let sceneFile = join(sceneDir, 'main.show.md');
  if (existsSync(sceneFile) && !force) {
    throw new Error(`Starter scene already exists at ${sceneFile}. Pass --force to overwrite.`);
  }
  mkdirSync(sceneDir, { recursive: true });

  let audioLines = [];
  let manifestFile = null;
  let words = [
    { text: 'Welcome', startMs: 120, endMs: 650 },
    { text: 'to', startMs: 680, endMs: 850 },
    { text: 'the', startMs: 880, endMs: 1050 },
    { text: 'guided', startMs: 1080, endMs: 1550 },
    { text: 'product', startMs: 1580, endMs: 2150 },
    { text: 'tour.', startMs: 2180, endMs: 2750 },
    { text: 'Here', startMs: 3100, endMs: 3500 },
    { text: 'you', startMs: 3550, endMs: 3820 },
    { text: 'can', startMs: 3860, endMs: 4160 },
    { text: 'inspect', startMs: 4200, endMs: 4820 },
    { text: 'the', startMs: 4860, endMs: 5050 },
    { text: 'architecture', startMs: 5100, endMs: 5980 },
    { text: 'diagram', startMs: 6020, endMs: 6720 },
    { text: 'and', startMs: 6780, endMs: 7020 },
    { text: 'follow', startMs: 7060, endMs: 7600 },
    { text: 'the', startMs: 7640, endMs: 7850 },
    { text: 'key', startMs: 7900, endMs: 8300 },
    { text: 'workflow', startMs: 8350, endMs: 9120 },
    { text: 'steps', startMs: 9180, endMs: 9700 },
    { text: 'in', startMs: 9760, endMs: 9980 },
    { text: 'order.', startMs: 10040, endMs: 10650 },
  ];

  if (mode === 'audio') {
    let releaseDir = join(targetDir, 'audio', 'voice-demo', 'starter');
    let clipsDir = join(releaseDir, 'clips');
    let alignedDir = join(releaseDir, 'aligned');
    mkdirSync(clipsDir, { recursive: true });
    mkdirSync(alignedDir, { recursive: true });

    let sampleAudio = Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00robla-starter-audio-placeholder', 'utf8');
    let audioDigest = sha256Hex(sampleAudio).slice(0, 12);
    let clipFileName = `01-${safeId}-${audioDigest}.mp3`;
    let clipRel = `clips/${clipFileName}`;
    let clipPath = join(clipsDir, clipFileName);
    writeFileSync(clipPath, sampleAudio);

    let speech = words.map((word) => word.text).join(' ');
    let sequence = buildAlignedSequence({
      audioBytes: sampleAudio,
      durationMs: 11_200,
      locale: safeLocale,
      speaker: 'voice-demo',
      transcript: speech,
      words,
    });
    let alignedRel = `aligned/01-${safeId}.json`;
    let alignedPath = join(alignedDir, `01-${safeId}.json`);
    writeFileSync(alignedPath, `${JSON.stringify(sequence, null, 2)}\n`);

    let { manifestJson } = buildAudioManifest({
      voiceId: 'voice-demo',
      locale: safeLocale,
      narrationLocale: langTag,
      clips: [{
        id: safeId,
        kind: 'short',
        speech,
        audioPath: clipPath,
        deliveryFile: clipRel,
        alignedPath,
        alignedSequenceFile: alignedRel,
      }],
    });
    manifestFile = join(releaseDir, 'manifest.json');
    writeFileSync(manifestFile, manifestJson);
    audioLines = [
      `@audio ../../../audio/voice-demo/starter/${clipRel}`,
      `@align ../../../audio/voice-demo/starter/${alignedRel}`,
    ];
  }

  let frontmatterLines = [
    '---',
    `id: ${safeId}`,
    `lang: ${langTag}`,
    'showmd: v1',
    `narration: ${mode}`,
    'speechWait: explicit',
    'title: Welcome',
    'chat: Starting the guided tour.',
    '---',
  ];
  let sceneSource = [
    ...frontmatterLines,
    '',
    `## [${safeId} | mode=read] Welcome`,
    ...audioLines,
    '',
    '<!-- @go projects/demo -->Welcome to the guided product tour.',
    'Here you can inspect the <!-- @show media/demo/image/architecture -->architecture diagram',
    'and follow the <!-- @select article.demo.workflow as:underline -->key workflow steps<!-- /select --> in order.',
    '',
  ].join('\n');
  writeFileSync(sceneFile, sceneSource);

  return {
    mode,
    targetDir,
    scenesDir: join(targetDir, 'scenes'),
    sceneFile,
    manifestFile,
    locale: safeLocale,
  };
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

async function main() {
  let raw = process.argv.slice(2);
  let [command, ...rest] = raw;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    return;
  }
  if (command === '--version' || command === '-v') {
    process.stdout.write(`${readPackageVersion()}\n`);
    return;
  }

  let { positionals, flags } = parseCliArgs(rest);
  if (flags['--help'] || flags['-h']) {
    printHelp();
    return;
  }

  if (command === 'init') {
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
  }

  if (command === 'inspect') {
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
  }

  if (command === 'check') {
    let dir = resolve(positionals[0] || '.');
    let result = checkShowCatalog(dir, {
      locale: flags['--locale'] || '',
      requireAudio: Boolean(flags['--require-audio']),
    });
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (let error of result.errors) {
        process.stderr.write(`${error.file}:${error.line}: ${error.message}\n`);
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
  }

  if (command === 'rhythm') {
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
  }

  if (command === 'compile') {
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
  }

  if (command === 'align') {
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
  }

  if (command === 'manifest') {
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
  }

  if (command === 'avatar-pack') {
    let [rigPath, skinDir] = positionals;
    let outDir = flags['--out'] || '';
    if (!rigPath || !skinDir || !outDir) {
      process.stderr.write('robla avatar-pack requires <rig.json>, <skinDir> and --out <dir>\n');
      process.exitCode = 1;
      return;
    }
    let scale = Number(flags['--scale'] || 1);
    let rig = JSON.parse(readFileSync(resolve(rigPath), 'utf8'));
    let { avatar, atlas } = packAvatar({ rig, skin: readSkin(rig, resolve(skinDir)), scale });
    mkdirSync(resolve(outDir), { recursive: true });
    writeFileSync(join(resolve(outDir), 'avatar.json'), `${JSON.stringify(avatar)}\n`);
    writeFileSync(join(resolve(outDir), avatar.atlas.file), encodePng(atlas));
    let vertices = avatar.layers.reduce((sum, layer) => sum + layer.mesh.vertices.length, 0);
    process.stdout.write(`robla avatar-pack OK: ${avatar.layers.length} layers, ${vertices} vertices, atlas ${atlas.width}x${atlas.height} -> ${outDir}\n`);
    return;
  }

  if (command === 'avatar-check') {
    let [avatarPath] = positionals;
    if (!avatarPath) {
      process.stderr.write('robla avatar-check requires <avatar.json>\n');
      process.exitCode = 1;
      return;
    }
    let report = checkAvatar(JSON.parse(readFileSync(resolve(avatarPath), 'utf8')));
    process.stdout.write(flags['--json'] ? `${JSON.stringify(report, null, 2)}\n` : formatAvatarReport(report));
    if (report.problems.length) process.exitCode = 1;
    return;
  }

  if (command === 'avatar-overrides') {
    let [avatarPath, overridesPath] = positionals;
    if (!avatarPath) {
      process.stderr.write('robla avatar-overrides requires <avatar.json>\n');
      process.exitCode = 1;
      return;
    }
    let overrides = overridesPath ? JSON.parse(readFileSync(resolve(overridesPath), 'utf8')) : undefined;
    let { avatar, ...report } = checkOverrides({ avatarFile: resolve(avatarPath), overrides });
    if (avatar && flags['--out']) writeFileSync(resolve(flags['--out']), `${JSON.stringify(avatar)}\n`);
    if (!report.valid) process.exitCode = 1;
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify({ ...report, overrides: undefined }, null, 2)}\n`);
      return;
    }
    let lines = report.valid
      ? [
        `robla avatar-overrides OK${report.overrides ? '' : ' (no overrides)'}: ${report.findings.length} finding(s), ${report.added.length} added by the overrides`,
        ...report.added.map((finding) => `  + ${finding.message}`),
      ]
      : ['robla avatar-overrides refused:', ...report.errors.map((error) => `  - ${error}`)];
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  }

  if (command === 'avatar-workspace') {
    let [folder] = positionals;
    if (!folder) {
      process.stderr.write('robla avatar-workspace requires <characterDir>\n');
      process.exitCode = 1;
      return;
    }
    let production = createProductionCommands();
    let sheets = (flags['--sheets'] ?? '').split(',').filter(Boolean);
    let parents = Object.fromEntries(sheets.map((slot) => [slot, null]));
    let summary = production.run('workspace.inventory', { folder: resolve(folder), id: flags['--id'], preset: flags['--preset'], parents, at: flags['--at'] });
    let actions = production.run('stage.suggest', { folder: resolve(folder) });
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify({ ...summary, actions }, null, 2)}\n`);
      return;
    }
    let lines = [
      `robla avatar-workspace: ${summary.slots} slot(s), ${summary.variants} variant(s), ${summary.stale.length} stale`,
      ...summary.stale.map((entry) => `  stale ${entry.slot}/${entry.variant}: ${entry.reason}`),
      ...summary.results.filter((result) => result.severity !== 'advisory').map((result) => `  ${result.severity}${result.waivedBy ? ` (waived ${result.waivedBy})` : ''}: ${result.message}`),
      `  advisory: ${summary.results.filter((result) => result.severity === 'advisory').length} finding(s), see --json`,
      'next:',
      ...actions.slice(0, 8).map((action) => `  ${action.action} ${action.target}: ${action.reason}`),
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  }

  if (command === 'avatar-editor') {
    let [folder] = positionals;
    if (!folder) {
      process.stderr.write('robla avatar-editor requires <characterDir>\n');
      process.exitCode = 1;
      return;
    }
    let { startEditorServer } = await import('../src/production/editor-server.js');
    let { server, url } = await startEditorServer(resolve(folder), { port: Number(flags['--port'] ?? 0) });
    let { writable, holder } = await (await fetch(`${url}editor.json`)).json();
    process.stdout.write(`robla avatar-editor: ${url} (${writable ? 'writes to the folder' : `read-only, held by ${holder.owner} pid ${holder.pid}`}; Ctrl+C to stop)\n`);
    // Closing the server gives up the folder's writer lock.
    for (let signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
    return;
  }

  if (command === 'avatar-catalog') {
    let production = createProductionCommands();
    let items = production.run('catalog.search', { text: positionals.join(' '), stage: flags['--stage'], kind: flags['--kind'] });
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify(items, null, 2)}\n`);
      return;
    }
    let lines = items.map((item) => `${item.id}@${item.itemVersion} [${item.status}] ${item.title}: ${item.summary}`);
    process.stdout.write(`${lines.join('\n') || 'robla avatar-catalog: nothing found'}\n`);
    return;
  }

  if (command === 'export') {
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
  }

  process.stderr.write(`Unknown command "${command}". Run "robla --help".\n`);
  process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
