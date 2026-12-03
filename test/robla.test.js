import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  alignNarrationWords,
  analyzeTourRhythm,
  buildAlignedSequence,
  buildAudioManifest,
  canonicalizeJson,
  checkShowMdScene,
  compileShowCatalog,
  parseShowMdV1,
  readShowCatalog,
  sha256Hex,
  validateAudioManifest,
} from '../src/index.js';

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

  it('ships the public robla agent skill in package metadata', () => {
    let pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.ok(Array.isArray(pkg.files) && pkg.files.includes('skills/'));
    let skill = readFileSync(new URL('../skills/robla/SKILL.md', import.meta.url), 'utf8');
    assert.match(skill, /^---\nname: robla\n/u);
    assert.match(skill, /\nlicense: MIT\n/u);
  });
});
