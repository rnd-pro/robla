import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { rehearseAvatar } from '../src/avatar/rehearsal.js';
import { createProductionCommands } from '../src/production/commands.js';
import { variantView } from '../src/production/editor/editor-model.js';
import { DECISIONS } from '../src/production/production-graph.js';
import { makeCharacter } from './helpers/character.js';

test('a changed material invalidates dependent work, including the map, but leaves the pose branch intact', (t) => {
  let folder = makeCharacter();
  t.after(() => rmSync(folder, {
    recursive: true,
    force: true,
  }));
  let { run } = createProductionCommands();
  let call = (name, args) => run(name, {
    folder,
    ...args,
  });
  let pose = {
    role: 'pose',
    slot: 'master',
  };
  let decisions = Object.fromEntries(DECISIONS.map((key) => [key, 'reviewed']));
  let plan = (slot, inputs, notes = decisions) => call('production.plan', {
    slot,
    inputs,
    kind: slot === 'response' ? 'map' : 'character',
    decisions: notes,
  });
  let record = (slot, variant, conversation) => {
    let workspace = call('workspace.get');
    let { inputs } = call('production.prepare', { slot });
    call('production.record', {
      slot,
      variant,
      sha256: workspace.slots[slot].variants[variant].sha256,
      inputs,
      conversation,
      prompt: 'Regenerate ' + slot,
    });
    call('variant.judge', {
      slot,
      variant,
      status: 'accepted',
    });
  };
  for (let slot of ['lock', 'response']) {
    copyFileSync(join(folder, 'layers/head.png'), join(folder, 'layers', slot + '.png'));
  }
  call('workspace.inventory');
  plan('head', [pose], {});
  assert.throws(() => call('production.prepare', { slot: 'head' }), /overlap/);
  plan('head', [pose]);
  record('head', 'v1', 'make-head');
  assert.throws(() => record('head', 'wide', 'other'), /Resume/);
  record('head', 'wide', 'make-head');
  plan('lock', [
    pose,
    {
      role: 'material',
      slot: 'head',
    },
  ]);
  assert.throws(() => record('lock', 'v1', 'make-head'), /separate conversation/);
  record('lock', 'v1', 'make-lock');
  plan('response', [{
    role: 'pose',
    slot: 'lock',
  }]);
  record('response', 'v1', 'make-map');
  assert.throws(() => plan('head', [{
    role: 'pose',
    slot: 'response',
  }]), /Cyclic/);
  let select = (variant) => call('variant.select', {
    slot: 'head',
    variant,
  });
  select('wide');
  assert.equal(call('production.prepare', { slot: 'lock' }).conversation, null);
  assert.throws(() => call('production.prepare', { slot: 'response' }), /out of date/);
  assert.equal(call('production.prepare', { slot: 'head' }).conversation, 'make-head');
  select('v1');
  assert.equal(call('production.prepare', { slot: 'response' }).conversation, 'make-map');
  writeFileSync(join(folder, 'master.png'), 'replaced outside the editor');
  assert.throws(() => call('production.prepare', { slot: 'response' }), /inventory/);
});

test('the editor uses live placement only for the exact master and variant used in the build', (t) => {
  let folder = makeCharacter();
  t.after(() => rmSync(folder, {
    recursive: true,
    force: true,
  }));
  let { run } = createProductionCommands();
  let { slots } = run('workspace.get', { folder });
  run('production.plan', {
    folder,
    kind: 'character',
    slot: 'head',
    decisions: {},
    inputs: [{
      role: 'pose',
      slot: 'master',
    }],
  });
  mkdirSync(join(folder, 'out'));
  let refresh = (masterSha256) => {
    writeFileSync(join(folder, 'out/source-placements.json'), JSON.stringify({
      masterSha256,
      masterKind: 'character',
      parts: {
        head: {
          origin: [7, -3],
          scale: 2,
          sha256: slots.head.variants.v1.sha256,
        },
      },
    }));
    run('workspace.inventory', { folder });
    return run('workspace.get', { folder });
  };
  let built = refresh(slots.master.variants.master.sha256);
  let view = variantView(built, 'head', 'v1');
  assert.equal(view.layer.x, 7);
  assert.equal(view.layer.scale, 0.5);
  assert.equal(built.slots.head.variants.wide.placement, undefined);
  assert.equal(refresh('0'.repeat(64)).slots.head.variants.v1.placement, undefined);
});

test('a pinned root alone cannot clear a folding mesh or validate a bad shadow probe', () => {
  let avatar = JSON.parse(readFileSync(new URL('../examples/avatar/avatar.json', import.meta.url)));
  let layer = avatar.layers[0];
  let root = avatar.nodes[0].id;
  let moving = 'test-bend';
  avatar.parameters.push({
    id: moving,
    min: 0,
    max: 1,
    default: 0,
  });
  avatar.nodes.push({
    id: 'tip',
    type: 'bone',
    parent: root,
    axes: [moving],
    pivot: [0, 0],
    keyforms: [
      [0, 0, 0, 1, 1],
      [0, -260, 0, 1, 1],
    ],
  });
  let weights = Array(45).fill(0);
  weights[1] = 1;
  layer.bind = [
    ['tip', weights],
    [root, weights.map((weight) => 1 - weight)],
  ];
  let probe = {
    support: root,
    pins: [0],
    tips: [1],
  };
  let result = rehearseAvatar(avatar, { [layer.id]: probe });
  let row = result.layers.find((part) => part.id === layer.id);
  assert.ok(row.seam < 0.01 && row.tip > 200);
  assert.ok(row.findings.includes('inversion') && row.area < 0);
  assert.throws(() => rehearseAvatar(avatar, {
    [layer.id]: {
      shadow: avatar.layers[1].id,
      contact: 0,
      cast: 99999,
    },
  }), /shadow contact/);
});
