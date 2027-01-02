import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { encodePng } from '../src/avatar/png.js';
import { createProductionCommands } from '../src/production/commands.js';
import { makeCharacter } from './helpers/character.js';

function portrait(t) {
  let folder = makeCharacter();
  t.after(() => rmSync(folder, {
    recursive: true,
    force: true,
  }));
  mkdirSync(join(folder, 'portrait'));
  let reopen = () => {
    let {
      run,
    } = createProductionCommands();
    return (command, args) => run(command, {
      folder,
      ...args,
    });
  };
  let call = reopen();
  call('portrait.plan');
  return {
    folder,
    call,
    reopen,
  };
}

test('a queued calculation survives reopening, and a changed artifact cannot be reused', t => {
  let {
    folder,
    call,
    reopen,
  } = portrait(t);
  let registration = () => call('portrait.status').steps.find(row => row.slot === 'registration');
  let task = {
    step: 'registration',
    input: registration().input,
    job: 'mask/1',
    state: 'queued',
  };
  call('portrait.record', task);
  call = reopen();
  call('portrait.plan');
  assert.deepEqual(call('portrait.status').waiting, [
    'registration',
  ]);
  assert.throws(() => call('portrait.record', {
    ...task,
    job: 'mask/2',
  }), /active job/);
  let path = 'portrait/mask.json';
  writeFileSync(join(folder, path), '{}');
  call('portrait.record', {
    ...task,
    state: 'ready',
    files: [
      path,
    ],
  });
  let baseline = registration();
  assert.equal(baseline.state, 'ready');
  let comparison = {
    ...task,
    job: 'comparison/1',
  };
  call('portrait.observe', comparison);
  call = reopen();
  assert.deepEqual(registration(), baseline);
  assert.equal(call('portrait.status').observations[0].state, 'queued');
  assert.throws(() => call('portrait.observe', {
    ...comparison,
    input: '0'.repeat(64),
  }), /current portrait inputs/);
  call('portrait.observe', {
    ...comparison,
    state: 'review',
  });
  assert.deepEqual(registration(), baseline);
  writeFileSync(join(folder, path), '{"changed":true}');
  assert.equal(registration().state, 'stale');
  assert.equal(registration().revision, null);
});

test('an inventoried guide without a generator branch is checked on disk', t => {
  let {
    folder,
    call,
  } = portrait(t);
  call('variant.judge', {
    slot: 'head',
    variant: 'v1',
    status: 'accepted',
  });
  let face = call('workspace.get').graph.face;
  call('production.plan', {
    ...face,
    slot: 'face',
    inputs: [
      ...face.inputs,
      {
        slot: 'head',
        role: 'guide',
      },
    ],
  });
  let guide = () => call('portrait.status').sources.find(item => item.slot === 'head');
  assert.ok(guide().revision);
  writeFileSync(join(folder, 'layers/head.png'), 'changed');
  assert.equal(guide().action, 'workspace.inventory');
  assert.equal(guide().revision, null);
});

test('moving a master and changing the canvas invalidates earlier pose inputs', t => {
  let {
    folder,
    call,
  } = portrait(t);
  let {
    input,
  } = call('portrait.status').steps.find(row => row.slot === 'registration');
  let file = join(folder, 'master.png');
  mkdirSync(join(folder, 'candidates'));
  copyFileSync(file, join(folder, 'candidates/master-1.png'));
  let width = 80;
  let height = 100;
  let data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 10; y < height; y++) {
    for (let x = 12; x < 65; x++) data[4 * (y * width + x)] = 0;
  }
  writeFileSync(file, encodePng({
    width,
    height,
    data,
  }));
  call('workspace.inventory');
  let workspace = call('workspace.get');
  assert.deepEqual(workspace.canvas, {
    width,
    height,
  });
  let previous = workspace.slots.master.variants['candidate-1'];
  assert.equal(previous.file, 'candidates/master-1.png');
  assert.ok(previous.findings.length);
  for (let finding of previous.findings) assert.equal(finding.subject, previous.file);
  assert.throws(() => call('portrait.record', {
    step: 'registration',
    input,
    state: 'running',
    job: 'mask/1',
  }), /changed inputs/);
});

test('a jump within a take is reported and cannot stand in for graded expression coverage', t => {
  let {
    folder,
    call,
  } = portrait(t);
  let path = 'portrait/trace.json';
  let sample = {
    take: 'left',
    ms: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    weight: .35,
    expression: 'warm',
    open: 0,
    blink: 0,
  };
  let trace = [
    sample,
    {
      ...sample,
      ms: 40,
      yaw: -.12,
    },
  ];
  writeFileSync(join(folder, path), JSON.stringify(trace));
  let report = call('portrait.rehearse', {
    path,
  });
  assert.match(report.warnings[0], /yaw jump/);
  assert.ok(report.missing.includes('warm 0.68 left'));
  assert.ok(!report.missing.includes('warm 0.35 left'));
  trace[1].ms = 0;
  writeFileSync(join(folder, path), JSON.stringify(trace));
  assert.throws(() => call('portrait.rehearse', {
    path,
  }), /Time must increase/);
});
