import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { AVATAR_CHECKS } from '../src/avatar/check.js';
import { AVATAR_EFFECTS } from '../src/avatar/effects.js';
import { encodePng } from '../src/avatar/png.js';
import {
  ALPHA_NOISE_MAX,
  checkSeverities,
  createProductionCommands,
  createWorkspace,
  DEFAULT_CATALOG,
  judgeFindings,
  loadCatalog,
  passportFor,
  recordWaiver,
  grantWaiver,
  searchCatalog,
  selectVariant,
  staleVariants,
  takeSnapshot,
  compareSnapshots,
  restoreSnapshot,
  validateCatalogItem,
  validateWorkspace,
  landmarkResidual,
  layerClass,
  suggest,
} from '../src/production/index.js';
import { makeCharacter } from './helpers/character.js';

const ROOT = new URL('../', import.meta.url);

/** A canvas with a filled rectangle of one colour. */
function card(width, height, [x0, y0, x1, y1], colour, noise = 0) {
  let data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let at = 4 * (y * width + x);
      if (x >= x0 && x < x1 && y >= y0 && y < y1) data.set(colour, at);
      else if (noise && (x + y) % noise === 0) data[at + 3] = 3;
    }
  }
  return { width, height, data };
}

test('the seed catalog loads, and every check, effect and skill reference resolves', () => {
  let catalog = loadCatalog(DEFAULT_CATALOG);
  assert.deepEqual(catalog.errors, []);
  for (let id of Object.keys(AVATAR_CHECKS)) assert.ok(catalog.get(`check/${id}`), `no catalog item for check ${id}`);
  for (let kind of Object.keys(AVATAR_EFFECTS)) assert.equal(catalog.get(`effect/${kind}`).engine, AVATAR_EFFECTS[kind]);
  for (let item of catalog.items) {
    for (let ref of item.code ?? []) {
      let [file, symbol] = ref.split('#');
      let path = new URL(file, ROOT);
      assert.ok(existsSync(path), `${item.id}: ${file} does not exist`);
      if (symbol && !file.endsWith('/')) {
        let name = symbol.split('.')[0];
        assert.match(readFileSync(path, 'utf8'), new RegExp(`\\b${name}\\b`), `${item.id}: ${ref} not found`);
      }
    }
    for (let { doc, anchor } of item.knowledge) {
      if (!doc.startsWith('robla:')) continue;
      let text = readFileSync(new URL(doc.slice('robla:'.length), ROOT), 'utf8');
      assert.ok(text.includes(anchor), `${item.id}: "${anchor}" is not in ${doc}`);
    }
  }
});

test('a catalog item needs its versioned shape', () => {
  let { errors } = validateCatalogItem({ schema: 'robla-catalog-item', version: 1, id: 'trait/x', kind: 'trait', itemVersion: '1', status: 'done', title: 'x', summary: 'y', knowledge: [] });
  assert.ok(errors.some((error) => error.includes('itemVersion')));
  assert.ok(errors.some((error) => error.includes('status')));
});

test('search finds the steam effect and leaves deprecated items out', () => {
  let catalog = loadCatalog(DEFAULT_CATALOG);
  assert.deepEqual(searchCatalog(catalog, { text: 'vapour', kind: 'effect' }).map((item) => item.id), ['effect/steam']);
  let s4 = searchCatalog(catalog, { stage: 'S4' });
  assert.ok(s4.findIndex((item) => item.status === 'approved') < s4.findIndex((item) => item.status === 'experimental'));
});

test('a trait changes a check severity, and a hard check stays hard', () => {
  let catalog = loadCatalog(DEFAULT_CATALOG);
  let paper = checkSeverities(catalog, { 'trait/style-paper-cutout': '1.0.0' });
  assert.equal(paper.get('check/parallax.none').severity, 'advisory');
  assert.equal(checkSeverities(catalog, {}).get('check/parallax.none').severity, 'gate');
  assert.equal(paper.get('check/format.valid').severity, 'hard');
});

test('only a person grants a waiver, and a hard finding is never waived', () => {
  let catalog = loadCatalog(DEFAULT_CATALOG);
  let severities = checkSeverities(catalog, {});
  let workspace = createWorkspace({ id: 'a', canvas: { width: 10, height: 10 } });
  let findings = [{ check: 'head.depths', subject: 'head.pitch', message: 'flat' }, { check: 'format.valid', subject: null, message: 'bad' }];
  let proposed = recordWaiver(workspace, { check: 'check/head.depths', reason: 'paper', by: 'agent-1', role: 'agent' });
  assert.equal(judgeFindings(proposed.workspace, findings, severities)[0].blocking, true);
  assert.throws(() => grantWaiver(proposed.workspace, proposed.id, { by: 'agent-1', role: 'agent' }));
  let granted = grantWaiver(proposed.workspace, proposed.id, { by: 'Alex', role: 'owner' });
  let [depths, format] = judgeFindings(granted, findings, severities);
  assert.equal(depths.blocking, false);
  assert.equal(depths.waivedBy, proposed.id);
  assert.equal(format.blocking, true);
  let hard = recordWaiver(granted, { check: 'check/format.valid', reason: 'x', by: 'Alex', role: 'owner' });
  assert.equal(judgeFindings(hard.workspace, findings, severities)[1].blocking, true);
});

test('a passport records canvas, framing, alpha noise and the colour match on its parent', () => {
  let master = card(40, 60, [5, 5, 35, 60], [200, 10, 10, 255]);
  let layer = card(40, 60, [10, 10, 20, 20], [200, 10, 10, 255], 2);
  let passport = passportFor(layer, { file: 'l.png', sha256: '0'.repeat(64), canvas: { width: 40, height: 60 }, parent: { slot: 'master', sha256: '1'.repeat(64), image: master } });
  assert.equal(passport.registration.colourMatch, 1);
  assert.deepEqual(passport.bounds, [10, 10, 10, 10]);
  assert.equal(passport.alpha.noiseMax, 3);
  assert.equal(passport.alpha.noiseBaseline, ALPHA_NOISE_MAX);
  assert.deepEqual(passport.findings, [], 'faint alpha up to 20/255 is the generator\'s baseline, not a finding');
  let faint = card(40, 60, [10, 10, 20, 20], [200, 10, 10, 255], 2);
  faint.data[4 * (50 * 40 + 30) + 3] = 20;
  let baseline = passportFor(faint, { file: 'f.png', sha256: '6'.repeat(64), canvas: { width: 40, height: 60 } });
  assert.deepEqual([baseline.alpha.noiseMax, baseline.alpha.noiseSpecks, baseline.findings], [20, 0, []], 'alpha 20 is still the baseline');
  let specked = card(40, 60, [10, 10, 20, 20], [200, 10, 10, 255], 2);
  specked.data[4 * (50 * 40 + 30) + 3] = 21;
  specked.data[4 * (2 * 40 + 2) + 3] = 200;
  let noisy = passportFor(specked, { file: 'n.png', sha256: '4'.repeat(64), canvas: { width: 40, height: 60 } });
  assert.deepEqual([noisy.alpha.noiseMax, noisy.alpha.noiseSpecks], [21, 1], 'a faint speck counts, a solid dot is drawn content');
  assert.deepEqual(noisy.findings.map((finding) => finding.check), ['layer.alpha-noise']);
  let reference = passportFor(specked, { file: 'master.png', sha256: '5'.repeat(64), canvas: { width: 40, height: 60 }, layer: false });
  assert.deepEqual(reference.findings, [], 'a master is a reference the rig does not draw');
  let cut = passportFor(card(40, 50, [0, 0, 40, 50], [1, 2, 3, 255]), { file: 'm.png', sha256: '2'.repeat(64), canvas: { width: 40, height: 60 }, framing: true });
  assert.deepEqual(cut.findings.map((finding) => finding.check), ['layer.canvas', 'framing.edges']);
  let studio = (rect) => {
    let image = card(40, 60, rect, [30, 30, 30, 255]);
    for (let i = 0; i < image.data.length; i += 4) if (!image.data[i + 3]) image.data.set([250, 250, 250, 255], i);
    return passportFor(image, { file: 'master.png', sha256: '7'.repeat(64), framing: true, layer: false });
  };
  assert.deepEqual(studio([5, 5, 35, 60]).findings, [], 'a flat studio background is not the figure; the bottom may cut');
  assert.deepEqual(studio([0, 5, 35, 60]).findings.map((finding) => finding.check), ['framing.edges'], 'a figure on a studio background cut by a side');
  let other = passportFor(card(40, 60, [10, 10, 20, 20], [10, 200, 10, 255]), { file: 'o.png', sha256: '3'.repeat(64), parent: { slot: 'master', sha256: '1'.repeat(64), image: master } });
  assert.deepEqual(other.findings.map((finding) => finding.check), ['registration.not-on-master'], 'a part the master does not show');
  let onCandidate = passportFor(card(40, 60, [10, 10, 20, 20], [10, 200, 10, 255]), { file: 'o.png', sha256: '3'.repeat(64), parent: { slot: 'head', sha256: '1'.repeat(64), image: master } });
  assert.deepEqual(onCandidate.findings.map((finding) => finding.check), ['registration.colour-match'], 'on another parent it is a colour match');
});

test('a mostly painted layer is scored on its comparable pixels, in a window near its placement', () => {
  // The parent shows a dark iris in the middle of a light eye white; the layer paints white over the iris.
  let parent = card(40, 60, [5, 5, 35, 25], [230, 220, 215, 255]);
  for (let y = 8; y < 22; y += 1) for (let x = 12; x < 28; x += 1) parent.data.set([60, 90, 40, 255], (y * 40 + x) * 4);
  let layer = card(40, 60, [5, 5, 35, 25], [230, 220, 215, 255]);
  let mask = (rect) => card(40, 60, rect, [255, 255, 255, 255]);
  let options = { file: 'w.png', sha256: '8'.repeat(64), canvas: { width: 40, height: 60 }, parent: { slot: 'eye-source', sha256: '9'.repeat(64), image: parent }, window: { shiftPx: 2, scale: 0.01 } };
  let whole = passportFor(layer, options);
  assert.ok(whole.registration.colourMatch < 0.8, 'the painted iris area does not match the parent');
  assert.deepEqual(whole.registration.window, { shiftPx: 2, scale: 0.01 });
  assert.ok(Math.abs(whole.registration.x) <= 2 && Math.abs(whole.registration.y) <= 2, 'the search stays inside its window');
  let sides = mask([5, 5, 12, 25]);
  let right = mask([28, 5, 35, 25]);
  for (let i = 0; i < sides.data.length; i += 1) sides.data[i] = Math.max(sides.data[i], right.data[i]);
  let scored = passportFor(layer, { ...options, comparable: sides });
  assert.equal(scored.registration.comparable.colourMatch, 1);
  assert.equal(scored.registration.comparable.pixels, 280);
  assert.ok(scored.registration.comparable.share > 0.45);
  assert.deepEqual(scored.findings, [], 'scored like for like, it passes on the pixels the parent shows');
  let sliver = passportFor(layer, { ...options, comparable: mask([5, 5, 7, 25]) });
  assert.deepEqual(sliver.findings.map((finding) => finding.check), ['registration.visual-review'], 'too little to compare is judged by a person, never passed');
  let state = passportFor(layer, { ...options, layerClass: 'alternate', comparable: mask([5, 5, 7, 25]) });
  assert.deepEqual(state.findings, [], 'an alternate state is not scored against the parent');
});

test('the inventory of a character folder keeps decisions and marks layers of a replaced master stale', () => {
  let folder = mkdtempSync(join(tmpdir(), 'robla-character-'));
  try {
    mkdirSync(join(folder, 'layers', 'head'), { recursive: true });
    mkdirSync(join(folder, 'candidates'));
    let master = card(40, 60, [5, 5, 35, 60], [200, 10, 10, 255]);
    writeFileSync(join(folder, 'master.png'), encodePng(master));
    writeFileSync(join(folder, 'candidates', 'master-1.png'), encodePng(master));
    writeFileSync(join(folder, 'candidates', 'master-2.png'), encodePng(card(40, 60, [6, 6, 34, 60], [190, 10, 10, 255])));
    writeFileSync(join(folder, 'layers', 'head.png'), encodePng(card(40, 60, [10, 10, 30, 30], [200, 10, 10, 255])));
    writeFileSync(join(folder, 'layers', 'head', 'wide.png'), encodePng(card(40, 60, [8, 10, 32, 30], [200, 10, 10, 255])));
    writeFileSync(join(folder, 'candidates', 'montage.png'), encodePng(card(120, 60, [0, 0, 120, 60], [9, 9, 9, 255])));
    writeFileSync(join(folder, 'layers', 'head', 'head-compare.png'), encodePng(card(80, 60, [0, 0, 80, 60], [9, 9, 9, 255])));
    let production = createProductionCommands();
    let first = production.run('workspace.inventory', { folder, id: 'test', preset: 'preset/creature-cartoon' });
    assert.equal(first.slots, 2, 'a montage or comparison image is neither a slot nor a variant');
    assert.equal(first.variants, 4, 'master-1 is the master itself and folds into it');
    let workspace = production.run('workspace.get', { folder });
    assert.ok(validateWorkspace(workspace).valid);
    assert.equal(workspace.catalog.lock['preset/creature-cartoon'], '0.1.0');
    assert.equal(workspace.catalog.lock['trait/material-fur-hair'], '1.0.0');
    assert.equal(workspace.slots.head.selected, 'v1');

    production.run('variant.judge', { folder, slot: 'head', variant: 'v1', status: 'accepted', note: 'ok' });
    let a = production.run('snapshot.take', { folder, label: 'narrow', by: 'test' });
    production.run('variant.select', { folder, slot: 'head', variant: 'wide' });
    let b = production.run('snapshot.take', { folder, label: 'wide', by: 'test' });
    assert.deepEqual(production.run('snapshot.compare', { folder, a, b }), [{ slot: 'head', a: 'v1', b: 'wide' }]);
    production.run('snapshot.restore', { folder, id: a });

    writeFileSync(join(folder, 'master.png'), encodePng(card(40, 60, [4, 4, 36, 60], [180, 10, 10, 255])));
    let second = production.run('workspace.inventory', { folder });
    workspace = production.run('workspace.get', { folder });
    assert.equal(workspace.slots.head.selected, 'v1');
    assert.equal(workspace.slots.head.variants.v1.status, 'accepted');
    assert.equal(workspace.snapshots.length, 2);
    assert.deepEqual(second.stale.map((entry) => entry.variant).sort(), ['v1', 'wide']);
    let actions = production.run('stage.suggest', { folder });
    assert.match(actions[0].reason, /^stale/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the inventory is reproducible for a fixed time, and a passport keeps the colour match apart from landmarks', () => {
  let folder = mkdtempSync(join(tmpdir(), 'robla-character-'));
  try {
    mkdirSync(join(folder, 'layers'));
    writeFileSync(join(folder, 'master.png'), encodePng(card(40, 60, [5, 5, 35, 60], [200, 10, 10, 255])));
    writeFileSync(join(folder, 'layers', 'head.png'), encodePng(card(40, 60, [10, 10, 30, 30], [200, 10, 10, 255])));
    let at = '2026-12-10T00:00:00.000Z';
    let run = () => {
      rmSync(join(folder, 'avatar.workspace.json'), { force: true });
      createProductionCommands().run('workspace.inventory', { folder, id: 'same', at });
      return readFileSync(join(folder, 'avatar.workspace.json'), 'utf8');
    };
    let first = run();
    assert.equal(run(), first);
    let head = JSON.parse(first).slots.head.variants.v1;
    assert.equal(head.measuredAt, at);
    assert.equal(head.registration.method, 'colour-match-search');
    assert.equal(head.registration.colourMatch, 1);
    assert.equal(head.registration.landmarkResidualPx, null, 'no landmark metric yet: never filled from the colour match');
    writeFileSync(join(folder, 'layers', 'mouths.png'), encodePng(card(60, 40, [0, 0, 60, 40], [1, 2, 3, 255])));
    let sheet = createProductionCommands().run('workspace.inventory', { folder, parents: { mouths: null }, at });
    assert.deepEqual(sheet.results.filter((result) => result.subject === 'layers/mouths.png'), [], 'a sprite sheet is not held to the canvas');
    let mixed = JSON.parse(first);
    mixed.slots.head.variants.v1.registration.landmarkResidualPx = -1;
    assert.match(validateWorkspace(mixed).errors[0], /landmarkResidualPx/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a passport measured on an older noise baseline is measured again and keeps its judgement', () => {
  let folder = mkdtempSync(join(tmpdir(), 'robla-character-'));
  try {
    mkdirSync(join(folder, 'layers'));
    writeFileSync(join(folder, 'master.png'), encodePng(card(40, 60, [5, 5, 35, 60], [200, 10, 10, 255])));
    let head = card(40, 60, [10, 10, 30, 30], [200, 10, 10, 255]);
    head.data[4 * (50 * 40 + 30) + 3] = 12;
    writeFileSync(join(folder, 'layers', 'head.png'), encodePng(head));
    let production = createProductionCommands();
    production.run('workspace.inventory', { folder, id: 'old-baseline' });
    production.run('variant.judge', { folder, slot: 'head', variant: 'v1', status: 'accepted', note: 'ok' });
    let file = join(folder, 'avatar.workspace.json');
    let older = JSON.parse(readFileSync(file, 'utf8'));
    let passport = older.slots.head.variants.v1;
    passport.alpha = { ...passport.alpha, noiseSpecks: 1, noiseMax: 12, noiseBaseline: 8 };
    passport.findings.push({ check: 'layer.alpha-noise', subject: passport.file, message: 'over the baseline of 8/255' });
    writeFileSync(file, JSON.stringify(older));
    production.run('workspace.inventory', { folder });
    let again = production.run('workspace.get', { folder }).slots.head.variants.v1;
    assert.deepEqual([again.alpha.noiseBaseline, again.alpha.noiseMax, again.alpha.noiseSpecks], [ALPHA_NOISE_MAX, 12, 0]);
    assert.deepEqual(again.findings.filter((finding) => finding.check === 'layer.alpha-noise'), [], 'alpha 12 is within the baseline of 20');
    assert.equal(again.status, 'accepted');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('snapshots restore and compare selections in memory', () => {
  let workspace = createWorkspace({ id: 'w', canvas: { width: 1, height: 1 } });
  let passport = (sha) => ({ file: `${sha}.png`, sha256: sha.repeat(64), status: 'candidate' });
  workspace.slots.master = { role: 'master', parent: null, selected: 'm', variants: { m: passport('a') } };
  workspace.slots.head = { role: 'head', parent: 'master', selected: 'x', variants: { x: { ...passport('b'), parent: { slot: 'master', sha256: 'a'.repeat(64) } }, y: { ...passport('c'), parent: { slot: 'master', sha256: 'f'.repeat(64) } } } };
  assert.deepEqual(staleVariants(workspace).map((entry) => entry.variant), ['y']);
  let one = takeSnapshot(workspace, { by: 't' });
  let two = takeSnapshot(selectVariant(one.workspace, 'head', 'y'), { by: 't' });
  assert.deepEqual(compareSnapshots(two.workspace, one.id, two.id), [{ slot: 'head', a: 'x', b: 'y' }]);
  assert.equal(restoreSnapshot(two.workspace, one.id).slots.head.selected, 'x');
});

test('upgrading a pinned item shows its diff and writes only when confirmed', () => {
  let folder = mkdtempSync(join(tmpdir(), 'robla-catalog-'));
  let catalogFolder = join(folder, 'catalog');
  try {
    mkdirSync(join(catalogFolder, 'traits'), { recursive: true });
    let item = (version, band) => ({ schema: 'robla-catalog-item', version: 1, id: 'trait/fur', itemVersion: version, kind: 'trait', status: 'approved', title: 'Fur', summary: 'fur', knowledge: [], defaults: { band } });
    writeFileSync(join(catalogFolder, 'traits', 'fur@1.0.0.json'), JSON.stringify(item('1.0.0', 42)));
    writeFileSync(join(catalogFolder, 'traits', 'fur@1.1.0.json'), JSON.stringify(item('1.1.0', 52)));
    let production = createProductionCommands({ catalogFolder });
    let workspace = createWorkspace({ id: 'w', canvas: { width: 1, height: 1 }, lock: { 'trait/fur': '1.0.0' } });
    writeFileSync(join(folder, 'avatar.workspace.json'), JSON.stringify(workspace));
    let dry = production.run('project.upgradeItem', { folder, id: 'trait/fur', version: '1.1.0', by: 't' });
    assert.deepEqual(dry.diff, [{ key: 'itemVersion', from: '1.0.0', to: '1.1.0' }, { key: 'defaults', from: { band: 42 }, to: { band: 52 } }]);
    assert.equal(production.run('workspace.get', { folder }).catalog.lock['trait/fur'], '1.0.0');
    production.run('project.upgradeItem', { folder, id: 'trait/fur', version: '1.1.0', by: 't', confirm: true });
    let after = production.run('workspace.get', { folder });
    assert.equal(after.catalog.lock['trait/fur'], '1.1.0');
    assert.equal(after.decisions.at(-1).from, '1.0.0');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('check.run validates a packed avatar with the project severities', () => {
  let production = createProductionCommands();
  let report = production.run('check.run', { avatarFile: new URL('../examples/dialog-tour/assets/rocker/avatar.json', import.meta.url) });
  assert.equal(report.results.filter((result) => result.severity === 'hard').length, 0);
  assert.deepEqual(report.warnings.filter((warning) => warning.includes('effect')), []);
});

test('the landmark residual measures a placement in pixels on interior edges, and slot names pick the layer class', () => {
  let striped = card(80, 80, [0, 0, 80, 80], [240, 240, 240, 255]);
  for (let y = 0; y < 80; y += 1) {
    for (let x = 20; x < 80; x += 20) striped.data.set([10, 10, 10, 255], 4 * (y * 80 + x));
  }
  let layer = {
    width: 60,
    height: 60,
    data: new Uint8Array(60 * 60 * 4),
  };
  for (let y = 0; y < 60; y += 1) layer.data.set(striped.data.subarray(4 * ((y + 10) * 80 + 10), 4 * ((y + 10) * 80 + 70)), 4 * y * 60);
  assert.equal(landmarkResidual(layer, striped, { scale: 1, x: 10, y: 10 }).residualPx, 0);
  assert.equal(landmarkResidual(layer, striped, { scale: 1, x: 14, y: 10 }).residualPx, 4, 'a placement 4 px off');
  assert.equal(landmarkResidual(card(40, 40, [0, 0, 40, 40], [1, 2, 3, 255]), striped, { scale: 1, x: 0, y: 0 }).residualPx, null, 'no edges, no residual');
  assert.deepEqual(['head', 'torso', 'arm-screen-left', 'eye-whites', 'brows', 'mouth', 'eyes-closed', 'eye-irises-round'].map(layerClass), ['base', 'base', 'base', 'feature', 'feature', 'feature', 'alternate', 'alternate']);
});

test('suggestions move past a judged variant: waive the finding of an accepted one, replace a rejected one', () => {
  let finding = {
    check: 'layer.landmark-residual',
    subject: 'layers/torso.png',
    message: 'layers/torso.png: its edges sit 5 px from the master edges',
  };
  let workspace = (status, decisions = []) => ({
    slots: {
      torso: {
        selected: 'v1',
        variants: {
          v1: {
            file: 'layers/torso.png',
            status,
            findings: [finding],
          },
        },
      },
    },
    stages: {},
    decisions,
  });
  let first = (status, decisions) => suggest(workspace(status, decisions))[0] ?? null;
  assert.equal(first('candidate').action, 'variant.judge');
  assert.deepEqual([first('accepted').action, first('accepted').target], ['decision.waive', 'check/layer.landmark-residual']);
  assert.deepEqual([first('rejected').action, first('rejected').target], ['variant.select', 'torso']);
  let proposed = [{
    type: 'waiver',
    check: 'check/layer.landmark-residual',
    scope: 'avatar',
    state: 'proposed',
  }];
  assert.equal(first('accepted', proposed), null);
});

test('issues gather what is open, recorded issues are resolved once with a note, and phrases prefer the character\'s own lines', () => {
  let folder = makeCharacter();
  let production = createProductionCommands();
  try {
    let open = production.run('issues.list', { folder });
    assert.equal(open.baseLevelMet, null);
    assert.ok(open.issues.some((issue) => issue.kind === 'base' && /no packed avatar/.test(issue.message)));
    assert.throws(() => production.run('base.report', { folder }), /pack the rig first/);

    let id = production.run('issue.add', { folder, text: 'the hand flickers', subject: 'arm.l', by: 'test', role: 'agent' });
    assert.equal(id, 'iss-001');
    let recorded = production.run('issues.list', { folder }).issues.find((issue) => issue.kind === 'recorded');
    assert.equal(recorded.subject, 'arm.l');
    assert.throws(() => production.run('issue.resolve', { folder, id, note: '', by: 'test', role: 'agent' }), /needs a note/);
    production.run('issue.resolve', { folder, id, note: 'redrawn', by: 'test', role: 'agent' });
    assert.throws(() => production.run('issue.resolve', { folder, id, note: 'again', by: 'test', role: 'agent' }), /already resolved/);
    assert.ok(!production.run('issues.list', { folder }).issues.some((issue) => issue.kind === 'recorded'));
    assert.deepEqual(validateWorkspace(JSON.parse(readFileSync(join(folder, 'avatar.workspace.json'), 'utf8'))).errors, []);

    let base = production.run('phrases.list', { folder });
    assert.equal(base.model, 'google/gemini-2.5-pro-tts');
    assert.ok(base.phrases.length && base.phrases.every((phrase) => phrase.source === 'base' && !phrase.estimated && phrase.words.length));
    assert.deepEqual([...new Set(base.phrases.flatMap((phrase) => phrase.visemes))].sort(), ['a', 'default', 'ee', 'oh', 'slight']);

    mkdirSync(join(folder, 'voice'));
    writeFileSync(join(folder, 'voice', 'index.json'), JSON.stringify({
      voice: 'Own',
      model: 'local',
      turns: {
        hello: {
          audio: 'hello.opus',
          text: 'Hello, I am new here.',
        },
      },
    }));
    let own = production.run('phrases.list', { folder });
    assert.equal(own.voice, 'Own');
    assert.deepEqual(own.phrases.map(({ id, source, estimated, audio }) => ({ id, source, estimated, audio })), [{
      id: 'hello',
      source: 'character',
      estimated: true,
      audio: {
        root: 'character',
        path: 'voice/hello.opus',
      },
    }]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
