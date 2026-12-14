// The quality review and the handoffs of the shared workflow: a variant's acceptance apart from its outstanding
// checks, the problem pixels of a noisy layer, and a handoff from a person to an agent and back, where only a person
// accepts, never the one who responded, and an undo takes back only the change it names.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { decodePng, encodePng } from '../src/avatar/png.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { makeCharacter } from './helpers/character.js';

let character;
let scene;
let editor;
let sceneBase;

/** A small PNG data URL, as the page sends a captured frame. */
const FRAME = `data:image/png;base64,${encodePng({
  width: 4,
  height: 4,
  data: new Uint8Array(64).fill(255),
}).toString('base64')}`;

/**
 * @param {string} name
 * @param {unknown} [input]
 * @param {{ actor?: string, revision?: string, at?: string }} [options]
 */
async function post(name, input = {}, { actor = 'person', revision, at = editor.url } = {}) {
  let response = await fetch(`${at}api/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-robla-actor': actor,
      ...(revision ? { 'if-match': revision } : {}),
    },
    body: JSON.stringify(input),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

before(async () => {
  character = makeCharacter();
  // A speck of faint alpha over the baseline, away from the head: noise the build's cleaning leaves in place.
  let file = join(character, 'layers', 'head', 'wide.png');
  let image = decodePng(readFileSync(file));
  for (let y = 50; y < 53; y += 1) {
    for (let x = 2; x < 5; x += 1) image.data.set([200, 10, 10, 60], (y * image.width + x) * 4);
  }
  writeFileSync(file, encodePng(image));
  scene = mkdtempSync(join(tmpdir(), 'robla-scene-'));
  editor = await startEditorServer(character, {
    scenes: [scene],
    person: 'owner',
  });
  let { workspaces } = await (await fetch(`${editor.url}editor.json`)).json();
  sceneBase = `${editor.url}${workspaces.find((entry) => entry.kind === 'scene').base.slice(1)}`;
  let { revision } = (await post('workspace.get')).body;
  assert.equal((await post('workspace.inventory', {}, { revision })).status, 200);
});

after(() => {
  editor.server.close();
  for (let folder of [character, scene]) {
    rmSync(folder, {
      recursive: true,
      force: true,
    });
  }
});

test('the quality review tells a variant\'s acceptance apart from its outstanding checks, and shows the problem pixels', async () => {
  let { revision } = (await post('workspace.get')).body;
  assert.equal((await post('variant.judge', { slot: 'head', variant: 'wide', status: 'accepted', note: 'looked' }, { revision })).status, 200);
  let review = (await post('quality.review')).body.result;
  let wide = review.layers.find((layer) => layer.slot === 'head').variants.find((variant) => variant.variant === 'wide');
  assert.equal(wide.acceptance.status, 'accepted');
  let noise = wide.checks.find((check) => check.check === 'check/layer.alpha-noise');
  assert.equal(noise.outstanding, true, 'accepted, and the noise check still outstanding');
  assert.equal(noise.waiver, null);
  assert.equal(noise.mask, true);
  assert.ok(wide.frame, 'linked to its frame on the canvas');
  assert.ok(review.summary.acceptedWithOutstanding >= 1);
  let mask = (await post('quality.mask', { slot: 'head', variant: 'wide' })).body.result;
  assert.equal(mask.noise.specks, 9);
  assert.ok(mask.box.x <= 2 && mask.box.y <= 50, 'the box holds the speck');
  assert.match(mask.images.beforeMask, /^data:image\/png;base64,/);
  assert.match(mask.images.afterMask, /^data:image\/png;base64,/);
  let against = (await post('quality.mask', { slot: 'head', variant: 'wide', against: 'v1' })).body.result;
  assert.equal(against.against, 'v1');
  assert.equal(against.againstNoise.specks, 0, 'the variant compared has none');
});

test('a handoff goes from a person to an agent and back; only a person accepts, never the one who responded', async () => {
  let { revision } = (await post('workspace.get')).body;
  let created = await post('handoff.create', {
    note: 'a speck under the chin',
    target: {
      kind: 'layer',
      id: 'head',
      variant: 'wide',
    },
    revision,
    box: {
      x: 1,
      y: 49,
      width: 5,
      height: 5,
    },
    space: 'canvas',
    frameSize: {
      width: 4,
      height: 4,
    },
    pose: {
      mood: 'idle',
    },
    finding: {
      check: 'check/layer.alpha-noise',
      slot: 'head',
      variant: 'wide',
    },
    frame: FRAME,
  });
  assert.equal(created.status, 200, 'no if-match needed: a handoff is its own document');
  let item = created.body.result;
  assert.equal(item.id, 'ho-0001');
  assert.equal(item.kind, 'person');
  assert.equal(item.seen.revision, revision);
  assert.ok(existsSync(join(character, item.frame.file)), 'the captured frame is kept beside it');
  let listed = (await post('handoff.list', {}, { actor: 'agent' })).body.result;
  assert.equal(listed.handoffs[0].frameFile, join(character, item.frame.file));
  assert.equal((await post('handoff.frame', { id: item.id }, { actor: 'agent' })).body.result.dataUrl, FRAME);

  assert.equal((await post('handoff.respond', { id: item.id, note: 'cleaned the speck', ref: 'head/wide' }, { actor: 'agent' })).status, 200);
  let refused = await post('handoff.decide', { id: item.id, verdict: 'accepted' }, { actor: 'agent' });
  assert.equal(refused.status, 403, 'an agent does not accept');
  let commands = (await (await fetch(`${editor.url}editor.json`)).json()).commands;
  assert.equal(commands.find((command) => command.name === 'handoff.decide').person, true, 'no agent tool offers it');

  assert.equal((await post('handoff.decide', { id: item.id, verdict: 'reopened', note: 'still there' })).status, 200);
  assert.equal((await post('handoff.respond', { id: item.id, note: 'I removed it myself' })).status, 200);
  let self = await post('handoff.decide', { id: item.id, verdict: 'accepted' });
  assert.equal(self.status, 400);
  assert.match(self.body.error, /cannot also accept/);
  assert.equal((await post('handoff.respond', { id: item.id, note: 'checked at 4x' }, { actor: 'agent' })).status, 200);
  let accepted = await post('handoff.decide', { id: item.id, verdict: 'accepted' });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.result.decision.by, 'owner');

  let history = (await post('history.list', { limit: 50 })).body.result.entries;
  let decide = history.find((entry) => entry.command === 'handoff.decide' && entry.actor.kind === 'person');
  let undoRevision = (await post('workspace.get')).body.revision;
  let agentUndo = await post('history.undo', { seq: decide.seq }, { actor: 'agent', revision: undoRevision });
  assert.equal(agentUndo.status, 400, 'an agent cannot undo a person\'s decision');
  let undone = await post('history.undo', { seq: decide.seq }, { revision: undoRevision });
  assert.equal(undone.status, 200);
  let after = (await post('handoff.list')).body.result.handoffs[0];
  assert.equal(after.state, 'responded', 'the undo takes back the acceptance only');
  assert.equal(after.responses.length, 3, 'the responses stay');
});

test('a scene has a quality review and handoffs of its own, with the time and the actor states', async () => {
  let created = await post('scene.create', { title: 'Review' }, { revision: 'none', at: sceneBase });
  assert.equal(created.status, 200);
  let review = (await post('quality.review', {}, { at: sceneBase })).body.result;
  assert.ok(Array.isArray(review.findings));
  assert.equal(typeof review.summary.outstanding, 'number');
  let handed = await post('handoff.create', {
    note: 'the fog is too dense here',
    target: {
      kind: 'scene',
      id: 'review',
    },
    point: {
      x: 640,
      y: 360,
    },
    space: 'stage',
    timeMs: 1200,
    pose: {
      composition: 'desktop',
      actors: {},
    },
    frame: FRAME,
  }, { at: sceneBase });
  assert.equal(handed.status, 200);
  assert.equal(handed.body.result.timeMs, 1200);
  assert.ok(existsSync(join(scene, handed.body.result.frame.file)));
  assert.equal((await post('handoff.decide', { id: handed.body.result.id, verdict: 'accepted' }, { actor: 'agent', at: sceneBase })).status, 403);
});
