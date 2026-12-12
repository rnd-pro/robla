import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { createCommandEndpoint } from '../src/production/editor-endpoint.js';
import { buildGuide } from '../src/production/editor-guide.js';
import { fileRevision } from '../src/production/lock.js';
import { analyzeTourRhythm } from '../src/rhythm.js';
import { makeCharacter } from './helpers/character.js';
import { makeTour, tourScene } from './helpers/tour.js';

let folder;
let tour;
let endpoint;

beforeEach(() => {
  folder = makeCharacter();
  tour = makeTour();
  endpoint = createCommandEndpoint(folder, { person: 'owner' });
});

afterEach(() => {
  endpoint.release();
  for (let path of [folder, tour]) rmSync(path, { recursive: true, force: true });
});

const revision = () => fileRevision(join(folder, 'avatar.workspace.json'));
const write = (name, input, actor = 'agent') => endpoint.run(name, input, { actor, revision: revision() });

test('rhythm: pressing one control again is a step, and a last cue stays on screen until the next scene\'s first cue', () => {
  let { hints } = analyzeTourRhythm({ root: tour });
  assert.equal(hints.some((hint) => hint.kind === 'repeat-target'), false, 'two presses of nextStep');
  let short = hints.filter((hint) => hint.kind === 'short');
  assert.deepEqual(short.map((hint) => [hint.file, hint.word]), [['en/030-next/main.show.md', 'open.']],
    'the cta stays up while the next scene starts; the tour\'s last cue has nothing after it');
  assert.ok(short[0].atMs > 0);

  // A next scene that opens on another target right away ends the cta's time; one that opens on the cta again keeps
  // it in view until its first cue elsewhere.
  let next = join(tour, 'en', '030-next', 'main.show.md');
  let opening = (target) => writeFileSync(next, tourScene('next', `<!-- @show ${target} -->Now we slowly move along to the following part of the page, <!-- @mark source -->where the source of every tour lives in plain files you can <!-- @show finale -->open.`));
  let shortIn = (file) => analyzeTourRhythm({ root: tour }).hints.some((hint) => hint.kind === 'short' && hint.file === file);
  opening('pages');
  assert.equal(shortIn('en/020-cta/main.show.md'), true);
  opening('cta');
  assert.equal(shortIn('en/020-cta/main.show.md'), false);
});

test('tour.link records a tour, tour.check judges its findings with the catalog, and a person\'s waiver covers one', () => {
  let linked = write('tour.link', { scenes: tour });
  assert.equal(linked.status, 200, linked.body.error);
  assert.deepEqual(linked.body.result, [{ scenes: tour, locale: '' }]);
  assert.equal(write('tour.link', { scenes: folder }).status, 400, 'a folder without ShowMD scenes is refused');

  let { status, body } = endpoint.run('tour.check', {}, { actor: 'agent' });
  assert.equal(status, 200, body.error);
  let [report] = body.result.tours;
  assert.equal(report.scenes, tour);
  assert.equal(report.locale, 'en');
  assert.equal(report.sceneCount, 3);
  let short = report.results.find((result) => result.check === 'check/tour.rhythm.short');
  assert.equal(short.subject, `${tour}/en/030-next/main.show.md:13`);
  assert.match(short.message, /on "open\." at \d+\.\ds/u);
  assert.equal(short.severity, 'gate');
  assert.equal(short.from, 'check/tour.rhythm.short@1.0.0');
  assert.equal(short.blocking, true);
  assert.equal(body.result.blocking, report.blocking);

  // An agent's waiver stays proposed; a person's covers the finding's subject.
  assert.equal(write('decision.waive', { check: short.check, scope: short.subject, reason: 'a closing line' }).status, 200);
  let proposed = endpoint.run('tour.check', {}, { actor: 'agent' }).body.result.tours[0].results.find((result) => result.check === short.check);
  assert.equal(proposed.blocking, true);
  assert.equal(write('decision.waive', { check: short.check, scope: short.subject, reason: 'the tour ends on it' }, 'person').status, 200);
  let waived = endpoint.run('tour.check', { scenes: tour }, { actor: 'agent' }).body.result.tours[0].results.find((result) => result.check === short.check);
  assert.ok(waived.waivedBy);
  assert.equal(waived.blocking, false);

  assert.equal(endpoint.run('tour.check', { scenes: '/elsewhere' }, { actor: 'agent' }).status, 400);
  assert.deepEqual(write('tour.unlink', { scenes: tour }).body.result, []);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'avatar.workspace.json'), 'utf8')).tours, []);
});

test('a rhythm hint the analysis does not rate important never blocks, and the ShowMD check reports as tour.valid', () => {
  let broken = join(tour, 'en', '040-broken');
  mkdirSync(broken);
  writeFileSync(join(broken, 'main.show.md'), tourScene('broken', 'A scene that points at nothing <!-- @frobnicate x -->here and talks on for a long time without any cue at all, which leaves the page standing still for a while.'));
  assert.equal(write('tour.link', { scenes: tour }).status, 200);
  let [report] = endpoint.run('tour.check', {}, { actor: 'agent' }).body.result.tours;
  let valid = report.results.filter((result) => result.check === 'check/tour.valid');
  assert.ok(valid.length, 'the unknown command');
  assert.ok(valid.every((result) => result.subject.startsWith(`${tour}/en/040-broken/main.show.md:`)));
  let lowered = report.results.filter((result) => result.check === 'check/tour.rhythm.void' && result.severity === 'advisory');
  assert.ok(lowered.length, 'a void the analysis rates a hint, under a gate check');
  assert.ok(lowered.every((result) => !result.blocking));
});

test('the S8 guide offers the tour tools and the tour checks of the catalog', () => {
  let guide = buildGuide(endpoint, { stage: 'S8' });
  for (let tool of ['robla_tour_link', 'robla_tour_unlink', 'robla_tour_check']) assert.ok(guide.tools.stage.includes(tool), tool);
  let checks = guide.catalog.filter((item) => item.id.startsWith('check/tour.')).map((item) => item.id);
  assert.ok(checks.includes('check/tour.valid'));
  assert.ok(checks.includes('check/tour.rhythm.short'));
  let [cited] = guide.catalog.find((item) => item.id === 'check/tour.rhythm.short').knowledge;
  let skill = guide.skills.find((entry) => entry.doc === cited.doc && entry.anchor === cited.anchor);
  assert.ok(skill.text?.includes('Rhythm audit'));
});
