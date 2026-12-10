import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildAlignedSequence } from '../../src/align.js';
import { sha256Hex } from '../../src/hash.js';
import { buildAudioManifest } from '../../src/manifest.js';
import { SHOWMD_V1_NARRATION_MODES } from '../../src/parser.js';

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

export function scaffoldStarterTour(targetDir, { mode = 'text', locale = 'en', id = 'welcome', force = false }) {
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
