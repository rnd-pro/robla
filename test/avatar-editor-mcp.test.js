import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { PERFORM_TOOLS } from '../src/production/editor/perform-tools.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { toolName } from '../src/production/tool-names.js';
import { makeCharacter } from './helpers/character.js';

let folder;
let server;
let url;
let mcpUrl;
let token;

beforeEach(async () => {
  folder = makeCharacter();
  ({ server, url, mcpUrl, token } = await startEditorServer(folder, { person: 'owner' }));
});

afterEach(() => {
  server.close();
  rmSync(folder, {
    recursive: true,
    force: true,
  });
});

/**
 * An MCP client session against the editor, as an agent's would be.
 */
async function connect() {
  let nextId = 1;
  let sessionId = '';
  let rpc = async (method, params = {}) => {
    let response = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${token}`,
        ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: nextId++,
        method,
        params,
      }),
    });
    sessionId ||= response.headers.get('mcp-session-id') ?? '';
    let body = await response.json();
    if (body.error) throw new Error(body.error.message);
    return body.result;
  };
  let init = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: {
      name: 'test',
      version: '0',
    },
  });
  let call = async (name, input = {}) => {
    let result = await rpc('tools/call', {
      name,
      arguments: input,
    });
    return {
      error: result.isError ? result.content[0].text : null,
      value: result.isError ? null : JSON.parse(result.content[0].text),
      structured: result.structuredContent,
    };
  };
  return {
    init,
    rpc,
    call,
  };
}

test('MCP needs the bearer token and refuses another origin', async () => {
  let ask = (headers) => fetch(mcpUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {},
    }),
  }).then((response) => response.status);
  assert.equal(await ask({}), 401);
  assert.equal(await ask({ authorization: 'Bearer wrong' }), 401);
  assert.equal(await ask({
    authorization: `Bearer ${token}`,
    origin: 'https://example.com',
  }), 403);
  assert.equal(await ask({ authorization: `Bearer ${token}` }), 200);
});

test('MCP offers the page\'s command tools without the person-only ones, the guide and the interface tools', async () => {
  let { init, rpc } = await connect();
  assert.match(init.instructions, /robla_guide/);
  let { commands } = await fetch(`${url}editor.json`).then((response) => response.json());
  let names = new Set((await rpc('tools/list')).tools.map((tool) => tool.name));
  for (let command of commands) assert.equal(names.has(toolName(command.name)), !command.person, command.name);
  assert.ok(names.has('robla_guide'));
  assert.ok(names.has('robla_ui_state'));
  // The live avatar's performance runs in the page too, and an agent outside it reaches it the same way.
  for (let { name } of PERFORM_TOOLS) assert.ok(names.has(name), name);
});

test('an MCP write is based on the revision the session read, and a change in between asks for a new read', async () => {
  let agent = await connect();
  let blind = await agent.call('robla_snapshot_take', { label: 'blind' });
  assert.match(blind.error, /robla_workspace_get or robla_guide/);

  await agent.call('robla_workspace_get');
  let taken = await agent.call('robla_snapshot_take', { label: 'after a read' });
  assert.equal(taken.error, null);
  let onDisk = JSON.parse(readFileSync(join(folder, 'avatar.workspace.json'), 'utf8'));
  assert.ok(JSON.stringify(onDisk.snapshots).includes('after a read'));

  let person = await fetch(`${url}api/workspace.get`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-robla-actor': 'person',
    },
    body: '{}',
  }).then((response) => response.json());
  let personWrite = await fetch(`${url}api/snapshot.take`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-robla-actor': 'person',
      'if-match': person.revision,
    },
    body: JSON.stringify({ label: 'person' }),
  });
  assert.equal(personWrite.status, 200);
  let stale = await agent.call('robla_snapshot_take', { label: 'stale' });
  assert.match(stale.error, /changed on disk/);

  let guide = await agent.call('robla_guide');
  assert.equal((await agent.call('robla_snapshot_take', { label: 'after the guide' })).error, null);
  assert.ok(guide.value.stage.id);
  assert.ok(guide.value.rules.some((rule) => /only a person grants/.test(rule)));
});

test('an agent judges variants as itself and asks for the owner\'s verdict instead of giving it', async () => {
  let agent = await connect();
  let { value: workspace } = await agent.call('robla_workspace_get');
  let [slot, { selected }] = Object.entries(workspace.slots).find(([, entry]) => entry.selected);
  let judged = await agent.call('robla_variant_judge', {
    slot,
    variant: selected,
    status: 'accepted',
    note: 'clean edges, registered on the master',
  });
  assert.equal(judged.error, null);
  assert.deepEqual(judged.value.judgedBy, {
    by: 'agent',
    role: 'agent',
  });
  let verdict = await agent.call('robla_stage_set', {
    stage: 'S7',
    status: 'PASSED',
  });
  assert.match(verdict.error, /owner/);
  assert.equal((await agent.call('robla_stage_set', {
    stage: 'S7',
    status: 'AWAITING_OWNER',
  })).error, null);
});

test('the guide is also a resource and a prompt, and interface tools say when no page is open', async () => {
  let agent = await connect();
  let { resources } = await agent.rpc('resources/list');
  let guideUri = resources.find((entry) => entry.uri.startsWith('robla://guide/')).uri;
  let read = await agent.rpc('resources/read', { uri: guideUri });
  assert.ok(JSON.parse(read.contents[0].text).stages.length);
  let prompt = await agent.rpc('prompts/get', { name: 'robla_stage_brief' });
  assert.match(prompt.messages[0].content.text, /robla_guide/);
  let ui = await agent.call('robla_ui_state');
  assert.match(ui.error, /No editor page is open/);
});
