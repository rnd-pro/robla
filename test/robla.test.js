import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_COMPILE_TIMING,
  alignNarrationWords,
  analyzeTourRhythm,
  buildAlignedSequence,
  buildAudioManifest,
  canonicalizeJson,
  checkShowCatalog,
  checkShowMdScene,
  compileShowCatalog,
  estimateNarrationTimings,
  formatSrt,
  formatWebVtt,
  localeFromLang,
  parseShowMdV1,
  readShowCatalog,
  sha256Hex,
  validateAudioManifest,
} from '../src/index.js';
import { findScrollFaults } from '../src/rhythm-live.js';
import { buildTimeline } from '../src/player/schedule.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI_BIN = join(REPO_ROOT, 'bin', 'robla.js');

describe('robla ShowMD v1 toolchain', () => {
  it('parses frontmatter, inline cues, and wrapped @select phrases', () => {
    let source = [
      '---',
      'id: intro',
      'lang: ru-RU',
      'showmd: v1',
      'speechWait: explicit',
      'chat: Starting intro.',
      '---',
      '',
      '## [intro | mode=read] Intro',
      '@audio ../audio/clips/01-intro.mp3',
      '@align ../audio/aligned/01-intro.json',
      '',
      '<!-- @go profile/photo -->Привет мир.',
      '<!-- @select article.demo.block as:underline -->Посмотрите схему<!-- /select --> прямо здесь.',
    ].join('\n');

    let parsed = parseShowMdV1(source);
    assert.equal(parsed.errors.length, 0);
    assert.equal(parsed.scene.id, 'intro');
    assert.equal(parsed.scene.words.length, 6);
    assert.equal(parsed.scene.anchors.length, 2);
    assert.equal(parsed.scene.anchors[0].intent, 'go');
    assert.equal(parsed.scene.anchors[0].wordIndex, 0);
    assert.equal(parsed.scene.anchors[1].intent, 'select');
    assert.equal(parsed.scene.anchors[1].wordIndex, 2);
    assert.equal(parsed.scene.anchors[1].endWordIndex, 4);
  });

  it('keeps punctuation glued to a cue with the word before it', () => {
    let source = [
      '---',
      'id: intro',
      'lang: en-US',
      'showmd: v1',
      '---',
      '',
      '## [intro] Intro',
      '',
      'I <!-- @select phrase -->select it word by word<!-- /select -->. Then <!-- @show a -->go<!-- @show b -->on.',
    ].join('\n');
    let { errors, scene } = parseShowMdV1(source);
    assert.equal(errors.length, 0);
    assert.deepEqual(scene.words.map((word) => word.text), ['I', 'select', 'it', 'word', 'by', 'word.', 'Then', 'go', 'on.']);
    assert.equal(scene.anchors.find((anchor) => anchor.intent === 'select').endWordIndex, 6);
    assert.equal(scene.anchors.find((anchor) => anchor.target === 'b').wordIndex, 8);
  });

  it('builds aligned sequences, manifests, checks, compiles, and analyzes rhythm end-to-end', () => {
    let dir = mkdtempSync(join(tmpdir(), 'robla-test-'));
    try {
      let releaseDir = join(dir, 'audio', 'voice-main', 'rev1');
      let clipsDir = join(releaseDir, 'clips');
      let alignedDir = join(releaseDir, 'aligned');
      let sceneDir = join(dir, 'scenes', 'ru', '010-intro');
      mkdirSync(clipsDir, { recursive: true });
      mkdirSync(alignedDir, { recursive: true });
      mkdirSync(sceneDir, { recursive: true });

      let fakeAudio = Buffer.from('ID3-test-audio-bytes');
      let rawAudioPath = join(clipsDir, '01-intro-deadbeef0000.mp3');
      writeFileSync(rawAudioPath, fakeAudio);

      let sequence = buildAlignedSequence({
        audioBytes: fakeAudio,
        durationMs: 6000,
        locale: 'ru',
        speaker: 'voice-main',
        transcript: 'Привет это обзор платформы и схемы работы.',
        words: [
          { text: 'Привет', startMs: 100, endMs: 500 },
          { text: 'это', startMs: 600, endMs: 900 },
          { text: 'обзор', startMs: 1000, endMs: 1600 },
          { text: 'платформы', startMs: 1700, endMs: 2600 },
          { text: 'и', startMs: 2700, endMs: 2900 },
          { text: 'схемы', startMs: 3000, endMs: 3900 },
          { text: 'работы.', startMs: 4000, endMs: 5200 },
        ],
      });
      let alignedPath = join(alignedDir, '01-intro.json');
      writeFileSync(alignedPath, JSON.stringify(sequence, null, 2));

      let speech = 'Привет это обзор платформы и схемы работы.';
      let { manifest, manifestJson } = buildAudioManifest({
        voiceId: 'voice-main',
        locale: 'ru',
        clips: [{
          id: 'intro',
          kind: 'short',
          speech,
          audioPath: rawAudioPath,
          deliveryFile: 'clips/01-intro-deadbeef0000.mp3',
          alignedPath,
          alignedSequenceFile: 'aligned/01-intro.json',
        }],
      });
      writeFileSync(join(releaseDir, 'manifest.json'), manifestJson);
      assert.equal(validateAudioManifest(manifest).ok, true);

      let sceneText = [
        '---',
        'id: intro',
        'lang: ru-RU',
        'showmd: v1',
        'speechWait: explicit',
        'title: Intro',
        'chat: Starting intro.',
        '---',
        '',
        '## [intro | mode=read] Intro',
        '@audio ../../../audio/voice-main/rev1/clips/01-intro-deadbeef0000.mp3',
        '@align ../../../audio/voice-main/rev1/aligned/01-intro.json',
        '',
        '<!-- @go projects/demo -->Привет это обзор платформы и <!-- @show media/demo/image/arch -->схемы работы.',
      ].join('\n');
      let scenePath = join(sceneDir, 'main.show.md');
      writeFileSync(scenePath, sceneText);

      let catalog = readShowCatalog(join(dir, 'scenes'));
      assert.equal(catalog.errors.length, 0);
      assert.equal(catalog.scenes.length, 1);

      let checked = checkShowMdScene(sceneText, { file: scenePath });
      assert.deepEqual(checked.errors, []);
      assert.equal(checked.cues, 2);

      let directionScene = sceneText.replace('@go projects/demo', '@go directions/applied-ai');
      let crossPageError = checkShowMdScene(directionScene, { file: scenePath });
      assert.equal(crossPageError.errors.length, 1);
      let directionOwned = checkShowMdScene(directionScene, {
        file: scenePath,
        targetPage: (target) => (target === 'media/demo/image/arch' ? 'directions/applied-ai' : null),
      });
      assert.deepEqual(directionOwned.errors, []);

      let compiled = compileShowCatalog({
        root: join(dir, 'scenes'),
        locale: 'ru',
        show: { id: 'demo-show', prefix: 'demo-show', metadataKey: 'demoShow' },
      });
      assert.deepEqual(compiled.errors, []);
      assert.ok(compiled.project);
      let audioClips = compiled.project.cells.filter((cell) => cell.kind === 'audio-clip');
      assert.equal(audioClips.length, 1);

      let rhythm = analyzeTourRhythm({ root: join(dir, 'scenes'), locale: 'ru' });
      assert.equal(rhythm.scenes.length, 1);

      let repeatSceneText = [
        '---',
        'id: intro',
        'lang: ru-RU',
        'showmd: v1',
        'speechWait: explicit',
        'title: Intro',
        'chat: Starting intro.',
        '---',
        '',
        '## [intro | mode=read] Intro',
        '@audio ../../../audio/voice-main/rev1/clips/01-intro-deadbeef0000.mp3',
        '@align ../../../audio/voice-main/rev1/aligned/01-intro.json',
        '',
        '<!-- @go projects/demo -->Привет <!-- @mark profile.experience.15-plus marker:oval -->это обзор платформы и <!-- @show profile.experience -->схемы работы.',
      ].join('\n');
      writeFileSync(scenePath, repeatSceneText);
      let nestedRepeat = analyzeTourRhythm({ root: join(dir, 'scenes'), locale: 'ru' });
      let repeatHint = nestedRepeat.hints.find((hint) => hint.kind === 'repeat-target');
      assert.ok(repeatHint);
      assert.equal(repeatHint.level, 'important');
      assert.match(repeatHint.measure, /same zone twice in a row/u);

      let customZoneText = repeatSceneText
        .replace('profile.experience.15-plus', 'hero.badge')
        .replace('profile.experience', 'card.summary');
      writeFileSync(scenePath, customZoneText);
      let resolvedZone = analyzeTourRhythm({
        root: join(dir, 'scenes'),
        locale: 'ru',
        resolveZone: (target) => (target === 'hero.badge' || target === 'card.summary' ? 'hero-zone' : null),
      });
      assert.ok(resolvedZone.hints.some((hint) => hint.kind === 'repeat-target' && hint.level === 'important'));
      writeFileSync(scenePath, sceneText);

      let paired = alignNarrationWords(
        [{ text: 'Привет' }, { text: 'схемы' }],
        sequence.turns[0].words,
      );
      assert.equal(paired.paired, 2);
      assert.equal(paired.startMs[1], 3000);

      let { releaseId: _releaseId, revision: _revision, ...projection } = manifest;
      assert.equal(manifest.revision, sha256Hex(canonicalizeJson(projection)));
      assert.equal(manifest.releaseId, `cv-show-web-audio-release-v1:${manifest.revision}`);

      let strictSeq = buildAlignedSequence({
        audioBytes: Buffer.from('mp3'),
        durationMs: 1000,
        locale: 'ru',
        speaker: 'v',
        transcript: 'раз два три',
        words: [
          { text: 'раз', startMs: 100, endMs: 100 },
          { text: 'два', startMs: 90, endMs: 250 },
          { text: 'три', startMs: 240, endMs: 240 },
        ],
      });
      let strictWords = strictSeq.turns[0].words;
      for (let i = 0; i < strictWords.length; i += 1) {
        assert.ok(strictWords[i].endMs > strictWords[i].startMs);
        if (i > 0) assert.ok(strictWords[i].startMs >= strictWords[i - 1].endMs);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ships the public robla agent skill and example in package metadata', () => {
    let pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.ok(Array.isArray(pkg.files) && pkg.files.includes('skills/'));
    assert.ok(pkg.files.includes('examples/minimal-tour/'));
    let skill = readFileSync(new URL('../skills/robla/SKILL.md', import.meta.url), 'utf8');
    assert.match(skill, /^---\nname: robla\n/u);
    assert.match(skill, /\nlicense: MIT\n/u);
  });

  it('applies calibrated default compile budgets for select and route/number markers', () => {
    assert.deepEqual(DEFAULT_COMPILE_TIMING.speech.select, { leadMs: 1250, gestureDurationMs: 1000 });
    assert.equal(DEFAULT_COMPILE_TIMING.markerGestureMs.route, 2000);
    assert.equal(DEFAULT_COMPILE_TIMING.markerGestureMs['parallel-route'], 3200);
    assert.equal(DEFAULT_COMPILE_TIMING.markerGestureMs.number, 1200);

    let exampleScenes = join(REPO_ROOT, 'examples', 'minimal-tour', 'scenes');
    let compiled = compileShowCatalog({ root: exampleScenes, locale: 'en' });
    assert.deepEqual(compiled.errors, []);
    let cells = compiled.project.cells;
    let routeCell = cells.find((cell) => cell.cue?.annotation?.marker === 'route');
    assert.ok(routeCell);
    assert.equal(routeCell.timing.gestureDurationMs, 2000);
    assert.equal(routeCell.timing.leadMs, 2300);

    let selectCell = cells.find((cell) => cell.cue?.interaction?.type === 'select');
    assert.ok(selectCell);
    assert.equal(selectCell.timing.gestureDurationMs, 1000);
    assert.equal(selectCell.timing.leadMs, 1250);
  });

  it('accepts any valid BCP-47 primary subtag by default and enforces allowlists when passed', () => {
    assert.equal(localeFromLang('de-DE'), 'de');
    assert.equal(localeFromLang('ja-JP'), 'ja');
    assert.equal(localeFromLang('ru-RU', ['ru', 'en']), 'ru');
    assert.equal(localeFromLang('de-DE', ['ru', 'en']), null);
    assert.equal(localeFromLang('invalid-tag'), null);

    let germanScene = [
      '---',
      'id: start',
      'lang: de-DE',
      'showmd: v1',
      'chat: Hallo.',
      '---',
      '',
      '## [start | mode=read] Start',
      '',
      'Willkommen zur Tour.',
    ].join('\n');
    assert.deepEqual(checkShowMdScene(germanScene, { file: 'start.show.md' }).errors, []);
    let restricted = checkShowMdScene(germanScene, {
      file: 'start.show.md',
      supportedLocales: ['ru', 'en'],
    });
    assert.equal(restricted.errors.length, 1);
  });

  it('validates the bundled minimal-tour example and CLI init/check/rhythm/compile workflow', () => {
    let exampleScenes = join(REPO_ROOT, 'examples', 'minimal-tour', 'scenes');
    let checked = checkShowCatalog(exampleScenes);
    assert.deepEqual(checked.errors, []);
    assert.equal(checked.files, 3);
    assert.equal(checked.cues, 9);

    let rhythm = analyzeTourRhythm({ root: exampleScenes });
    assert.equal(rhythm.locale, 'en');
    assert.equal(rhythm.scenes.length, 3);
    assert.equal(rhythm.hints.filter((hint) => hint.level === 'important').length, 0);

    let dir = mkdtempSync(join(tmpdir(), 'robla-cli-test-'));
    try {
      let version = execFileSync(process.execPath, [CLI_BIN, '--version'], { encoding: 'utf8' }).trim();
      assert.match(version, /^\d+\.\d+\.\d+/u);

      execFileSync(process.execPath, [CLI_BIN, 'init', dir, '--locale', 'fr', '--id', 'bonjour'], {
        encoding: 'utf8',
      });
      let scenesDir = join(dir, 'scenes');
      let checkOut = execFileSync(process.execPath, [CLI_BIN, 'check', scenesDir], { encoding: 'utf8' });
      assert.match(checkOut, /robla check OK: 1 files, 3 cues/u);

      let rhythmOut = execFileSync(process.execPath, [CLI_BIN, 'rhythm', scenesDir, '--strict'], {
        encoding: 'utf8',
      });
      assert.match(rhythmOut, /Tour rhythm \(fr\): 1 scenes/u);

      let compiledOut = join(dir, 'out', 'project.json');
      execFileSync(process.execPath, [CLI_BIN, 'compile', scenesDir, '--out', compiledOut], {
        encoding: 'utf8',
      });
      assert.ok(existsSync(compiledOut));
      let project = JSON.parse(readFileSync(compiledOut, 'utf8'));
      assert.equal(project.schemaVersion, 'workspace-presentation-authoring-project-v2');
      assert.ok(project.cells.length > 0);

      let badAlign = spawnSync(process.execPath, [CLI_BIN, 'align'], { encoding: 'utf8' });
      assert.equal(badAlign.status, 1);
      assert.match(badAlign.stderr, /robla align requires/u);

      let missingCheck = spawnSync(process.execPath, [CLI_BIN, 'check', join(dir, 'does-not-exist')], {
        encoding: 'utf8',
      });
      assert.equal(missingCheck.status, 1);

      let audioDir = join(dir, 'audio-starter');
      execFileSync(process.execPath, [CLI_BIN, 'init', audioDir, '--mode', 'audio', '--locale', 'en', '--id', 'demo'], {
        encoding: 'utf8',
      });
      let audioScenes = join(audioDir, 'scenes');
      let strictAudioCheck = execFileSync(process.execPath, [CLI_BIN, 'check', audioScenes, '--require-audio'], {
        encoding: 'utf8',
      });
      assert.match(strictAudioCheck, /robla check OK: 1 files, 3 cues/u);

      let rebuiltManifest = execFileSync(
        process.execPath,
        [
          CLI_BIN,
          'manifest',
          join(audioDir, 'audio', 'voice-demo', 'starter'),
          '--voice',
          'voice-demo',
          '--locale',
          'en',
          '--catalog',
          audioScenes,
        ],
        { encoding: 'utf8' },
      );
      assert.match(rebuiltManifest, /robla manifest OK: 1 clips/u);

      let vttOut = execFileSync(
        process.execPath,
        [CLI_BIN, 'export', join(audioDir, 'audio', 'voice-demo', 'starter', 'aligned', '01-demo.json'), '--format', 'vtt'],
        { encoding: 'utf8' },
      );
      assert.match(vttOut, /^WEBVTT\n/u);
      assert.match(vttOut, /00:00:00\.120 -->/u);

      let srtOut = execFileSync(
        process.execPath,
        [CLI_BIN, 'export', join(scenesDir, 'fr', '010-bonjour', 'main.show.md'), '--format', 'srt'],
        { encoding: 'utf8' },
      );
      assert.match(srtOut, /^1\n00:00:00,150 -->/u);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports zero-audio text and browser TTS modes alongside strict audio enforcement', () => {
    let zeroAudioScenes = join(REPO_ROOT, 'examples', 'zero-audio-tour', 'scenes');
    let checked = checkShowCatalog(zeroAudioScenes);
    assert.deepEqual(checked.errors, []);
    assert.equal(checked.files, 1);
    assert.equal(checked.cues, 3);

    let strictCheck = checkShowCatalog(zeroAudioScenes, { requireAudio: true });
    assert.ok(strictCheck.errors.length > 0);

    let rhythm = analyzeTourRhythm({ root: zeroAudioScenes });
    assert.equal(rhythm.locale, 'en');
    assert.equal(rhythm.scenes.length, 1);
    assert.equal(rhythm.hints.filter((hint) => hint.level === 'important').length, 0);

    let compiled = compileShowCatalog({ root: zeroAudioScenes, locale: 'en' });
    assert.deepEqual(compiled.errors, []);
    assert.equal(compiled.project.assets.length, 0);
    let entry = compiled.project.script.metadata.show.entries.quickstart;
    assert.equal(entry.narrationMode, 'text');
    assert.equal(entry.media, null);
    assert.ok(entry.durationMilliseconds > 1000);

    let est = estimateNarrationTimings([{ text: 'Hello' }, { text: 'world.' }]);
    assert.equal(est.words.length, 2);
    assert.ok(est.words[1].startMs >= est.words[0].endMs);
    assert.match(formatWebVtt(est.words), /^WEBVTT\n/u);
    assert.match(formatSrt(est.words), /^1\n/u);

    let conflictScene = [
      '---',
      'id: mix',
      'lang: en-US',
      'showmd: v1',
      'narration: text',
      'chat: Hi.',
      '---',
      '',
      '## [mix | mode=read] Mix',
      '@audio ./clip.mp3',
      '<!-- @go pages/home -->Hello world today.',
    ].join('\n');
    let conflictCheck = checkShowMdScene(conflictScene, { file: 'mix.show.md' });
    assert.equal(conflictCheck.errors.length, 1);
    assert.match(conflictCheck.errors[0].message, /narration: text cannot be combined/u);

    let brokenDir = mkdtempSync(join(tmpdir(), 'robla-broken-'));
    try {
      let sceneDir = join(brokenDir, 'en', '010-bad');
      mkdirSync(sceneDir, { recursive: true });
      writeFileSync(join(sceneDir, 'main.show.md'), 'not frontmatter\n');
      let brokenCheck = checkShowCatalog(brokenDir);
      assert.equal(brokenCheck.files, 1);
      assert.ok(brokenCheck.errors.length >= 1);
    } finally {
      rmSync(brokenDir, { recursive: true, force: true });
    }
  });
});

describe('scene gestures', () => {
  it('carries a scene\'s gesture into its compiled turn and the timeline', () => {
    let root = mkdtempSync(join(tmpdir(), 'robla-gesture-'));
    try {
      let scene = (id, extra) => [
        '---',
        `id: ${id}`,
        'lang: en-US',
        'showmd: v1',
        'narration: text',
        'chat: Hi.',
        ...extra,
        '---',
        '',
        `## [${id} | mode=read] ${id}`,
        '<!-- @show title -->Hello there, everyone.',
      ].join('\n');
      for (let [folder, id, extra] of [
        [
          '010-hello',
          'hello',
          [
            'mood: happy',
            'gesture: needle-swing',
          ],
        ],
        [
          '020-plain',
          'plain',
          [],
        ],
      ]) {
        mkdirSync(join(root, 'en', folder), { recursive: true });
        writeFileSync(join(root, 'en', folder, 'main.show.md'), scene(id, extra));
      }
      let compiled = compileShowCatalog({ root, locale: 'en' });
      assert.deepEqual(compiled.errors, []);
      let turns = compiled.project.cells.filter((cell) => cell.turn).map((cell) => cell.turn);
      assert.equal(turns.find((turn) => turn.id === 'hello').gesture, 'needle-swing');
      assert.ok(!('gesture' in turns.find((turn) => turn.id === 'plain')));
      let timeline = buildTimeline(compiled.project);
      assert.deepEqual(timeline.turns.map(({ id, mood, gesture }) => ({
        id,
        mood,
        gesture,
      })), [
        {
          id: 'hello',
          mood: 'happy',
          gesture: 'needle-swing',
        },
        {
          id: 'plain',
          mood: null,
          gesture: null,
        },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('live tour rhythm', () => {
  let frames = (start, count, d, turn) => Array.from({ length: count }, (_, i) => ({
    t: start + i * 16, dt: 16, d, view: 440, box: '#sheet', turn,
  }));

  it('accepts smooth scrolling, also back some time later', () => {
    let { faults } = findScrollFaults([...frames(0, 20, 20, 'a'), ...frames(5000, 20, -20, 'b')]);
    assert.deepEqual(faults, []);
  });

  it('accepts a flicked page that glides to a stop', () => {
    let speeds = [60, 300, 420, 340, 260, 180, 110, 60, 20];
    let flick = speeds.map((d, i) => ({ ...frames(0, 1, d, 'a')[0], t: i * 16 }));
    assert.deepEqual(findScrollFaults(flick).faults, []);
  });

  it('reports a jump and the scroll that pulls straight back', () => {
    let { faults } = findScrollFaults([...frames(0, 1, 441, 'anyone'), ...frames(40, 10, -29, 'anyone')]);
    assert.deepEqual(faults.map(({ kind, turn }) => [kind, turn]), [['jump', 'anyone'], ['bounce', 'anyone']]);
  });
});
