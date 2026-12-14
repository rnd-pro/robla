import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { createOverrides } from '../src/avatar/overrides.js';
import { sha256Hex } from '../src/hash.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { acquireWriter, assertWriter, LOCK_FILE, readLock } from '../src/production/lock.js';
import { createProductionCommands } from '../src/production/commands.js';
import { createEditorClient } from '../src/production/editor/editor-client.js';
import { readOnlyNotice } from '../src/production/editor/editor-model.js';
import { decideWaiver } from '../src/production/workspace.js';
import { addLiveAvatar, makeCharacter } from './helpers/character.js';
import { waitFor } from './helpers/chrome.js';

let folder;
let server;
let url;

beforeEach(async () => {
  folder = makeCharacter();
  ({ server, url } = await startEditorServer(folder, { person: 'owner' }));
});

afterEach(() => {
  server.close();
  rmSync(folder, {
    recursive: true,
    force: true,
  });
});

const workspaceFile = () => join(folder, 'avatar.workspace.json');
const readWorkspace = () => JSON.parse(readFileSync(workspaceFile(), 'utf8'));

/**
 * @param {string} name
 * @param {unknown} [input]
 * @param {{ actor?: string, revision?: string | null, base?: string }} [options]
 */
async function post(name, input = {}, { actor = 'person', revision = null, base = url } = {}) {
  let response = await fetch(`${base}api/${name}`, {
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

const revisionNow = () => sha256Hex(readFileSync(workspaceFile()));

test('a write needs the revision it was based on, and is refused when the file changed on disk since', async () => {
  let other = Object.keys(readWorkspace().slots.head.variants).find((id) => id !== readWorkspace().slots.head.selected);
  let input = {
    slot: 'head',
    variant: other,
  };
  assert.equal((await post('variant.select', input)).status, 428);
  let read = await post('workspace.get');
  let written = await post('variant.select', input, { revision: read.body.revision });
  assert.equal(written.status, 200);
  assert.equal(written.body.revision, revisionNow());
  assert.equal(readWorkspace().slots.head.selected, other);

  let stale = await post('snapshot.take', {}, { revision: read.body.revision });
  assert.equal(stale.status, 412);
  assert.equal(stale.body.revision, written.body.revision);

  let workspace = readWorkspace();
  workspace.name = 'edited by hand';
  writeFileSync(workspaceFile(), JSON.stringify(workspace));
  let underneath = await post('snapshot.take', {}, { revision: written.body.revision });
  assert.equal(underneath.status, 412);
  assert.match(underneath.body.error, /changed on disk/);
  assert.equal(readWorkspace().snapshots.length, 1);
});

test('a workspace read answered after a write the page made meanwhile keeps the page on the written revision', async (t) => {
  let realFetch = globalThis.fetch;
  /** @type {Array<(revision: string) => void>} */
  let answers = [];
  globalThis.fetch = () => new Promise((resolve) => answers.push((revision) => resolve(new Response(JSON.stringify({
    result: {},
    revision,
  })))));
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  let client = createEditorClient('/');
  let read = client.call('workspace.get');
  let write = client.call('snapshot.take', {
    label: 'during a read',
  }, {
    write: true,
  });
  await waitFor(() => answers.length === 2, 'the read and the write sent');
  answers[1]('written');
  await write;
  answers[0]('before the write');
  await read;
  assert.equal(client.revision, 'written');
  let next = client.call('workspace.get');
  answers[2]('changed later');
  await next;
  assert.equal(client.revision, 'changed later', 'a read with no write meanwhile still moves the revision');
});

test('the endpoint validates write input and records who acted', async () => {
  let { revision } = (await post('workspace.get')).body;
  let bad = await post('snapshot.pin', {
    id: 'snap-001',
    pinned: 'yes',
  }, { revision });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /pinned must be of type boolean/);
  let missing = await post('variant.select', { slot: 'head' }, { revision });
  assert.equal(missing.status, 400);
  assert.match(missing.body.error, /variant is required/);
  let unknown = await post('variant.select', {
    slot: 'head',
    variant: 'nope',
  }, { revision });
  assert.equal(unknown.status, 400);
  assert.equal((await post('decision.waive', {
    check: 'not.a.check',
    reason: 'because',
  }, { revision })).status, 400);

  let snapshot = await post('snapshot.take', { label: 'agent pick' }, {
    actor: 'agent',
    revision,
  });
  assert.equal(snapshot.status, 200);
  let pinned = await post('snapshot.pin', {
    id: snapshot.body.result,
    pinned: true,
  }, { revision: snapshot.body.revision });
  assert.equal(pinned.status, 200);
  let saved = readWorkspace().snapshots.find((entry) => entry.id === snapshot.body.result);
  assert.equal(saved.by, 'agent');
  assert.equal(saved.pinned, true);
});

test('an agent\'s waiver stays proposed until a person confirms it; an agent cannot confirm', async () => {
  let { revision } = (await post('workspace.get')).body;
  let proposed = await post('decision.waive', {
    check: 'layer.alpha-noise',
    scope: 'layers/head.png',
    reason: 'noise under the hair line, invisible at 1x',
    role: 'owner',
  }, {
    actor: 'agent',
    revision,
  });
  assert.equal(proposed.status, 400, 'a role in the input is refused, the server decides it');
  proposed = await post('decision.waive', {
    check: 'layer.alpha-noise',
    scope: 'layers/head.png',
    reason: 'noise under the hair line, invisible at 1x',
  }, {
    actor: 'agent',
    revision,
  });
  assert.equal(proposed.status, 200);
  let id = proposed.body.result;
  let decision = readWorkspace().decisions.find((entry) => entry.id === id);
  assert.equal(decision.state, 'proposed');
  assert.equal(decision.role, 'agent');
  assert.equal(decision.check, 'check/layer.alpha-noise');

  let byAgent = await post('decision.grant', { id }, {
    actor: 'agent',
    revision: proposed.body.revision,
  });
  assert.equal(byAgent.status, 403);
  let byNobody = await post('decision.grant', { id }, {
    actor: 'admin',
    revision: proposed.body.revision,
  });
  assert.equal(byNobody.status, 403, 'an unknown actor is an agent');
  let byPerson = await post('decision.grant', { id }, { revision: proposed.body.revision });
  assert.equal(byPerson.status, 200);
  decision = readWorkspace().decisions.find((entry) => entry.id === id);
  assert.equal(decision.state, 'granted');
  assert.equal(decision.grantedBy, 'owner');
  assert.deepEqual(decision.finding, {
    check: 'check/layer.alpha-noise',
    subject: 'layers/head.png',
    message: '',
  });
  assert.equal(decision.decision.verdict, 'granted');
  assert.equal(decision.decision.by, 'owner');

  let own = await post('decision.waive', {
    check: 'check/layer.alpha-noise',
    reason: 'a person waives it at once',
  }, { revision: byPerson.body.revision });
  assert.equal(readWorkspace().decisions.find((entry) => entry.id === own.body.result).state, 'granted');
});

test('self-approval is refused on the shared path: an agent never decides a waiver, a proposer never decides its own', async () => {
  let { revision } = (await post('workspace.get')).body;
  let proposed = await post('decision.waive', {
    check: 'layer.alpha-noise',
    reason: 'agent says it is invisible',
    message: 'noise in the alpha',
  }, {
    actor: 'agent',
    revision,
  });
  let id = proposed.body.result;
  for (let name of ['decision.grant', 'decision.decline']) {
    let refused = await post(name, { id }, {
      actor: 'agent',
      revision: proposed.body.revision,
    });
    assert.equal(refused.status, 403, `${name} by an agent`);
  }
  let decision = readWorkspace().decisions.find((entry) => entry.id === id);
  assert.equal(decision.state, 'proposed');
  assert.equal(decision.finding.message, 'noise in the alpha');
  // Whatever the request claims, the one who proposed cannot decide it.
  assert.throws(() => decideWaiver(readWorkspace(), id, 'granted', {
    by: 'agent',
    role: 'human',
  }), /proposed waiver dec-\d+ and cannot also decide it/);
  let declined = await post('decision.decline', {
    id,
    note: 'visible on a dark stage',
  }, { revision: proposed.body.revision });
  assert.equal(declined.status, 200);
  decision = readWorkspace().decisions.find((entry) => entry.id === id);
  assert.equal(decision.state, 'declined');
  assert.deepEqual(decision.decision, {
    ...decision.decision,
    verdict: 'declined',
    by: 'owner',
    note: 'visible on a dark stage',
  });
  let twice = await post('decision.grant', { id }, { revision: declined.body.revision });
  assert.match(twice.body.error, /is declined already/);
});

test('overrides are saved to out/overrides.json only when they fit the packed avatar', async () => {
  let avatar = addLiveAvatar(folder);
  let sha256 = sha256Hex(readFileSync(join(folder, 'out', 'avatar.json')));
  let { revision } = (await post('workspace.get')).body;
  let overrides = {
    ...createOverrides(avatar, sha256),
    physics: {
      [avatar.physics[0].id]: {
        stiffness: 50,
      },
    },
  };
  let refused = await post('overrides.save', {
    overrides: {
      ...overrides,
      avatarSha256: 'a'.repeat(64),
    },
    base: 'none',
  }, { revision });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /overrides refused: avatar hash mismatch/);
  assert.throws(() => readFileSync(join(folder, 'out', 'overrides.json')));
  let saved = await post('overrides.save', {
    overrides,
    base: 'none',
  }, {
    actor: 'agent',
    revision,
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.result.file, 'out/overrides.json');
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'out', 'overrides.json'), 'utf8')), overrides);
  assert.equal((await (await fetch(`${url}editor.json`)).json()).liveOverrides, '/character/out/overrides.json');
});

test('a stale overrides save is refused and kept as a draft; the tuning saved meanwhile stays', async () => {
  let avatar = addLiveAvatar(folder);
  let sha256 = sha256Hex(readFileSync(join(folder, 'out', 'avatar.json')));
  let { revision } = (await post('workspace.get')).body;
  let tuned = (stiffness) => ({
    ...createOverrides(avatar, sha256),
    physics: {
      [avatar.physics[0].id]: {
        stiffness,
      },
    },
  });
  let read = await post('overrides.get');
  assert.deepEqual(read.body.result, {
    overrides: null,
    revision: 'none',
  });
  // The agent reads, then a person saves first.
  let byPerson = await post('overrides.save', {
    overrides: tuned(40),
    base: 'none',
  }, { revision });
  assert.equal(byPerson.status, 200);
  let personRevision = byPerson.body.result.revision;
  assert.equal(personRevision, sha256Hex(readFileSync(join(folder, 'out', 'overrides.json'))));

  // The audit's probe: the agent's object on its old base, after a fresh workspace read, is refused.
  let stale = await post('overrides.save', {
    overrides: tuned(70),
    base: 'none',
  }, {
    actor: 'agent',
    revision: (await post('workspace.get')).body.revision,
  });
  assert.equal(stale.status, 412);
  assert.match(stale.body.error, /kept as a draft/);
  assert.equal(JSON.parse(readFileSync(join(folder, 'out', 'overrides.json'), 'utf8')).physics[avatar.physics[0].id].stiffness, 40, 'the person\'s tuning stays');
  let { conflict } = stale.body;
  assert.equal(conflict.resource, 'overrides');
  assert.equal(conflict.revision, personRevision);
  assert.ok(conflict.conflicts.length, 'both changed the same values');
  let missing = await post('overrides.save', { overrides: tuned(70) }, { actor: 'agent' });
  assert.equal(missing.status, 400, 'a save names the revision it is based on');

  // The draft survives in the history and is settled deliberately.
  let history = (await post('history.list')).body.result;
  assert.deepEqual(history.resume.drafts.map((entry) => entry.seq), [conflict.draft]);
  assert.equal(history.resume.drafts[0].actor.kind, 'agent');
  assert.equal(history.resume.drafts[0].actor.trust, 'local');
  let workspaceRevision = (await post('workspace.get')).body.revision;
  let recovered = await post('history.recover', {
    seq: conflict.draft,
    prefer: 'mine',
  }, { revision: workspaceRevision });
  assert.equal(recovered.status, 200);
  assert.equal(JSON.parse(readFileSync(join(folder, 'out', 'overrides.json'), 'utf8')).physics[avatar.physics[0].id].stiffness, 70);
  assert.deepEqual((await post('history.list')).body.result.resume.drafts, []);
  // Saved on the current revision, the next save is accepted.
  let current = (await post('overrides.get')).body.result;
  let again = await post('overrides.save', {
    overrides: tuned(55),
    base: current.revision,
  }, { revision: workspaceRevision });
  assert.equal(again.status, 200);
});

test('an agent\'s edit is undone on its own; a person\'s later change stays', async () => {
  let { revision } = (await post('workspace.get')).body;
  let agentIssue = await post('issue.add', {
    text: 'brow too high',
    subject: 'head',
  }, {
    actor: 'agent',
    revision,
  });
  let agentStage = await post('stage.set', {
    stage: 'S4',
    status: 'IN_PROGRESS',
    note: 'agent tuning',
  }, {
    actor: 'agent',
    revision: agentIssue.body.revision,
  });
  let personIssue = await post('issue.add', {
    text: 'mouth seam',
  }, { revision: agentStage.body.revision });
  let entries = (await post('history.list')).body.result.entries;
  let stageEntry = entries.find((entry) => entry.command === 'stage.set');
  assert.equal(stageEntry.actor.kind, 'agent');
  assert.equal(stageEntry.actor.via, 'page');
  let refused = await post('history.undo', { seq: entries.find((entry) => entry.command === 'issue.add' && entry.actor.kind === 'person').seq }, {
    actor: 'agent',
    revision: personIssue.body.revision,
  });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /a person's change/);
  let undone = await post('history.undo', { seq: stageEntry.seq }, { revision: personIssue.body.revision });
  assert.equal(undone.status, 200);
  let workspace = readWorkspace();
  assert.equal(workspace.stages.S4.status, 'NOT_STARTED');
  assert.deepEqual(workspace.issues.map((issue) => issue.text), [
    'brow too high',
    'mouth seam',
  ]);
  let again = await post('history.undo', { seq: stageEntry.seq }, { revision: undone.body.revision });
  assert.match(again.body.error, /nothing of entry/);
});

test('one writer per folder: a second editor is read-only, other writers are refused, a dead holder is replaced', async () => {
  let lock = readLock(folder);
  assert.equal(lock.pid, process.pid);
  let second = await startEditorServer(folder);
  try {
    let info = await (await fetch(`${second.url}editor.json`)).json();
    assert.equal(info.writable, false);
    assert.equal(info.holder.owner, 'robla avatar-editor');
    let { revision } = (await post('workspace.get', {}, { base: second.url })).body;
    let refused = await post('snapshot.take', {}, {
      revision,
      base: second.url,
    });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /read-only/);
  } finally {
    second.server.close();
  }
  assert.equal(readLock(folder)?.pid, process.pid, 'closing the read-only editor keeps the writer\'s lock');

  writeFileSync(join(folder, LOCK_FILE), JSON.stringify({
    pid: process.pid + 100000,
    host: `${hostname()}-elsewhere`,
    owner: 'another machine',
    since: '2026-12-10T00:00:00.000Z',
  }));
  assert.throws(() => assertWriter(folder), /held by another machine/);
  assert.throws(() => createProductionCommands().run('snapshot.take', {
    folder,
    by: 'cli',
  }), /held by another machine/);

  writeFileSync(join(folder, LOCK_FILE), JSON.stringify({
    pid: 2 ** 22 + 7,
    host: hostname(),
    owner: 'a crashed editor',
    since: '2026-12-10T00:00:00.000Z',
  }));
  assert.equal(readLock(folder), null);
  let taken = acquireWriter(folder, 'test');
  assert.equal(readLock(folder).owner, 'test');
  taken.release();
  assert.equal(readLock(folder), null);
});

test('robla avatar-editor serves a folder as its writer until Ctrl+C, which frees it', async () => {
  let own = makeCharacter();
  let editor = spawn(process.execPath, [join(import.meta.dirname, '..', 'bin', 'robla.js'), 'avatar-editor', own]);
  let output = '';
  editor.stdout.on('data', (chunk) => {
    output += chunk;
  });
  editor.stderr.on('data', (chunk) => {
    output += chunk;
  });
  try {
    let address = await waitFor(() => output.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0] ?? (editor.exitCode !== null && 'exited'), 'the editor URL');
    assert.notEqual(address, 'exited', output);
    assert.match(output, /writes to the folder/);
    assert.equal((await (await fetch(`${address}editor.json`)).json()).writable, true);
    assert.ok(existsSync(join(own, LOCK_FILE)));
    let exited = once(editor, 'exit');
    editor.kill('SIGINT');
    await exited;
    assert.equal(existsSync(join(own, LOCK_FILE)), false);
  } finally {
    editor.kill();
    rmSync(own, {
      recursive: true,
      force: true,
    });
  }
});

/**
 * Runs `robla avatar-editor` with the given arguments and collects what it prints.
 *
 * @param {string[]} args
 */
function runEditorCli(args) {
  let editor = spawn(process.execPath, [join(import.meta.dirname, '..', 'bin', 'robla.js'), 'avatar-editor', ...args]);
  let run = {
    editor,
    stdout: '',
    stderr: '',
  };
  editor.stdout.on('data', (chunk) => {
    run.stdout += chunk;
  });
  editor.stderr.on('data', (chunk) => {
    run.stderr += chunk;
  });
  return run;
}

test('robla avatar-editor refuses a folder that does not exist or is a file, before it serves anything', async () => {
  let own = makeCharacter();
  let file = join(own, 'notes.txt');
  writeFileSync(file, '');
  let missing = join(own, 'no-such-folder');
  try {
    for (let [path, reason] of [
      [missing, 'does not exist'],
      [file, 'is not a folder'],
    ]) {
      let run = runEditorCli([path]);
      try {
        await waitFor(() => run.editor.exitCode !== null, `the editor to stop on ${reason}`, 10000);
        assert.equal(run.editor.exitCode, 1);
        assert.equal(run.stdout, '');
        assert.equal(run.stderr, `robla avatar-editor: ${path} ${reason}; give a character folder\n`);
      } finally {
        run.editor.kill();
      }
    }
    assert.equal(existsSync(missing), false);
  } finally {
    rmSync(own, {
      recursive: true,
      force: true,
    });
  }
});

test('a folder the editor cannot write to is served read-only, with the reason in place of a lock holder', { skip: process.getuid?.() === 0 && 'root writes to any folder' }, async () => {
  let own = makeCharacter();
  chmodSync(own, 0o555);
  let run = runEditorCli([own]);
  try {
    let address = await waitFor(() => run.stdout.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0] ?? (run.editor.exitCode !== null && 'exited'), 'the editor URL');
    assert.notEqual(address, 'exited', run.stdout + run.stderr);
    assert.equal(run.stderr, '');
    let info = await (await fetch(`${address}editor.json`)).json();
    assert.equal(info.writable, false);
    assert.equal(info.holder, null);
    assert.match(info.refusal, /EACCES/);
    assert.ok(run.stdout.includes(`: read-only, ${info.refusal}`), run.stdout);
    assert.equal(readOnlyNotice(info), `Read-only: ${info.refusal}`);
    let exited = once(run.editor, 'exit');
    run.editor.kill('SIGINT');
    await exited;
  } finally {
    run.editor.kill();
    chmodSync(own, 0o755);
    rmSync(own, {
      recursive: true,
      force: true,
    });
  }
});

test('robla avatar-editor starts on a scene folder alone; with no folder at all it says what it needs', async () => {
  let parent = mkdtempSync(join(tmpdir(), 'robla-scene-only-'));
  let scene = join(parent, 'new-scene');
  let run = runEditorCli([
    '--scene',
    scene,
  ]);
  try {
    let address = await waitFor(() => run.stdout.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0] ?? (run.editor.exitCode !== null && 'exited'), 'the editor URL');
    assert.notEqual(address, 'exited', run.stdout + run.stderr);
    let { workspaces } = await (await fetch(`${address}editor.json`)).json();
    assert.deepEqual(workspaces.map((entry) => entry.kind), ['scene']);
    assert.ok(existsSync(scene), 'the scene folder is made');
    let exited = once(run.editor, 'exit');
    run.editor.kill('SIGINT');
    await exited;
    let none = runEditorCli([]);
    await waitFor(() => none.editor.exitCode !== null, 'the editor to stop without a folder', 10000);
    assert.equal(none.editor.exitCode, 1);
    assert.match(none.stderr, /requires <characterDir>\.\.\. or --scene <sceneDir>/);
  } finally {
    run.editor.kill();
    rmSync(parent, {
      recursive: true,
      force: true,
    });
  }
});
