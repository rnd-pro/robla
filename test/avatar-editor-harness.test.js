import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { STAGES } from '../src/production/catalog.js';
import { startEditorServer } from '../src/production/editor-server.js';
import { createKnowledgeReader } from '../src/production/knowledge.js';
import { makeCharacter } from './helpers/character.js';

const RIGGING = 'skills/ui/robla-avatar-rigging.md';

let folder;
let teamMemory;
let server;
let url;
let mcpUrl;
let token;

before(async () => {
  folder = makeCharacter();
  teamMemory = mkdtempSync(join(tmpdir(), 'robla-team-memory-'));
  mkdirSync(join(teamMemory, 'skills', 'ui'), {
    recursive: true,
  });
  writeFileSync(join(teamMemory, RIGGING), [
    '# Rigging',
    '',
    'RULE: ACCEPTANCE_TOOLS',
    '  REQUIRE: the acceptance tools of stage 5 from the local copy',
    '',
    'RULE: STAGES',
    '  REQUIRE: another rule',
    '',
  ].join('\n'));
  ({ server, url, mcpUrl, token } = await startEditorServer(folder, {
    person: 'owner',
    teamMemory,
    teamMemoryEntry: 'https://example.com/team-memory-entry',
  }));
});

after(() => {
  server.close();
  for (let path of [folder, teamMemory]) {
    rmSync(path, {
      recursive: true,
      force: true,
    });
  }
});

/**
 * An MCP client session against the editor, with its event stream when asked for.
 */
async function connect() {
  let nextId = 1;
  let sessionId = '';
  let headers = () => ({
    accept: 'application/json, text/event-stream',
    authorization: `Bearer ${token}`,
    ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
  });
  let rpc = async (method, params = {}) => {
    let response = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        ...headers(),
        'content-type': 'application/json',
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
  /** The session's event stream: the notifications received so far, and a wait for the next matching one. */
  let listen = async () => {
    let controller = new AbortController();
    let response = await fetch(mcpUrl, {
      headers: {
        ...headers(),
        accept: 'text/event-stream',
      },
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    let received = [];
    let waiting = [];
    (async () => {
      let buffer = '';
      let decoder = new TextDecoder();
      try {
        for await (let chunk of response.body) {
          buffer += decoder.decode(chunk, {
            stream: true,
          });
          let parts = buffer.split('\n\n');
          buffer = parts.pop();
          for (let part of parts) {
            let data = part.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5)).join('');
            if (!data) continue;
            received.push(JSON.parse(data));
            for (let wait of waiting.splice(0)) wait();
          }
        }
      } catch {
        // closed
      }
    })();
    let next = async (match) => {
      let deadline = Date.now() + 5000;
      while (!received.some(match)) {
        if (Date.now() > deadline) throw new Error('no such notification');
        await new Promise((resolve) => {
          waiting.push(resolve);
          setTimeout(resolve, 200);
        });
      }
      return received.find(match);
    };
    return {
      received,
      next,
      close: () => controller.abort(),
    };
  };
  return {
    init,
    rpc,
    call,
    listen,
  };
}

/**
 * A write by the person at the editor page.
 *
 * @param {string} command
 * @param {Record<string, unknown>} input
 */
async function personWrites(command, input) {
  let base = {
    'content-type': 'application/json',
    'x-robla-actor': 'person',
  };
  let { revision } = await fetch(`${url}api/workspace.get`, {
    method: 'POST',
    headers: base,
    body: '{}',
  }).then((response) => response.json());
  let response = await fetch(`${url}api/${command}`, {
    method: 'POST',
    headers: {
      ...base,
      'if-match': revision,
    },
    body: JSON.stringify(input),
  });
  assert.equal(response.status, 200);
}

test('the guide lists the tools of every stage from the tool definitions', async () => {
  let agent = await connect();
  let { value: guide } = await agent.call('robla_guide');
  assert.deepEqual(guide.stages.map((stage) => stage.id), Object.keys(STAGES));
  for (let stage of guide.stages) assert.ok(stage.tools.length, `${stage.id} has no tools`);
  assert.ok(guide.stages.find((stage) => stage.id === 'S6').tools.includes('robla_ui_avatar_speak'));
  assert.ok(guide.tools.any.includes('robla_issues_list'));
  assert.ok(!guide.tools.any.includes('robla_decision_grant'));
  let { value: s2 } = await agent.call('robla_guide', {
    stage: 'S2',
  });
  assert.deepEqual(s2.tools.stage, s2.stages.find((stage) => stage.id === 'S2').tools);
});

test('the next actions hold the base-level gaps and open issues, and leave the owner\'s verdict and a person\'s decisions apart', async () => {
  let agent = await connect();
  await agent.call('robla_guide');
  let { value: issueId } = await agent.call('robla_issue_add', {
    text: 'the left arm is drawn over the torso',
    subject: 'arm.left',
  });
  assert.equal((await agent.call('robla_stage_set', {
    stage: 'S7',
    status: 'AWAITING_OWNER',
  })).error, null);
  let { value: guide } = await agent.call('robla_guide');
  assert.ok(guide.next.some((entry) => entry.kind === 'base'), 'a base-level gap is an agent action');
  let recorded = guide.next.find((entry) => entry.id === issueId);
  assert.equal(recorded.tool, 'robla_issue_resolve');
  assert.ok(guide.next.every((entry) => entry.who === 'agent'));
  assert.ok(!guide.next.some((entry) => entry.action === 'stage.set' && entry.target === 'S7'), 'the S7 verdict is not an agent action');
  let verdict = guide.waiting.find((entry) => entry.target === 'S7');
  assert.equal(verdict.who, 'owner');
  assert.equal(verdict.tool, null);

  assert.equal((await agent.call('robla_issue_resolve', {
    id: issueId,
    note: 'moved the arm layer behind the torso and looked at the rig',
  })).error, null);
  let { value: issues, structured } = await agent.call('robla_issues_list', {
    resolved: true,
  });
  // A client that reads only the structured content gets the result as well as the revision.
  assert.deepEqual(structured.result, issues);
  assert.ok(structured.revision);
  assert.ok(!issues.issues.some((entry) => entry.id === issueId));
  let resolved = issues.resolved.find((entry) => entry.id === issueId);
  assert.equal(resolved.resolution.by, 'agent');
  assert.match(resolved.resolution.note, /behind the torso/);
  assert.equal((await agent.call('robla_issues_list')).value.resolved, undefined);
  assert.equal((await agent.call('robla_guide')).value.resolvedIssues, 1);
});

test('the stage guide serves Team Memory skill text from a local copy, or says where to read it', async () => {
  let agent = await connect();
  let { resources } = await agent.rpc('resources/list');
  let stageUri = resources.find((entry) => entry.uri.endsWith('/S5')).uri;
  let { resourceTemplates } = await agent.rpc('resources/templates/list');
  assert.ok(resourceTemplates.some((entry) => entry.uriTemplate.endsWith('{workspace}/{stage}')));
  let read = await agent.rpc('resources/read', {
    uri: stageUri,
  });
  let guide = JSON.parse(read.contents[0].text);
  assert.equal(guide.stage.id, 'S5');
  let local = guide.skills.find((entry) => entry.doc === `team-memory:${RIGGING}` && entry.anchor === 'ACCEPTANCE_TOOLS');
  assert.match(local.text, /acceptance tools of stage 5 from the local copy/);
  assert.doesNotMatch(local.text, /another rule/);
  let missing = guide.skills.find((entry) => entry.source === 'team-memory' && entry.anchor !== 'ACCEPTANCE_TOOLS');
  assert.equal(missing.text, null);
  assert.match(missing.read, /Read it yourself through your Team Memory access \(entry point https:\/\/example\.com\/team-memory-entry\)/);
  assert.ok(guide.skills.some((entry) => entry.source === 'robla' && entry.text));
  let brief = await agent.rpc('prompts/get', {
    name: 'robla_stage_brief',
    arguments: {
      stage: 'S5',
    },
  });
  assert.match(brief.messages[0].content.text, /acceptance tools of stage 5 from the local copy/);
  // Reading the guide resource sets the revision the session's writes are based on.
  assert.equal((await agent.call('robla_snapshot_take', {
    label: 'after the guide resource',
  })).error, null);
});

test('a local Team Memory copy without the cited section is named as such, not as a missing copy', () => {
  let read = createKnowledgeReader({
    teamMemory,
  });
  let absent = read({
    doc: `team-memory:${RIGGING}`,
    anchor: 'NO_SUCH_RULE',
  });
  assert.equal(absent.text, null);
  assert.match(absent.read, /local copy of the document has no such section/);
  assert.doesNotMatch(absent.read, /has no local copy/);
  let uncopied = read({
    doc: 'team-memory:skills/ui/elsewhere.md',
    anchor: 'ACCEPTANCE_TOOLS',
  });
  assert.match(uncopied.read, /the editor has no local copy of it/);
});

test('a connected session hears on its event stream when another writer changes the workspace', async () => {
  let watcher = await connect();
  let writer = await connect();
  assert.deepEqual(watcher.init.capabilities.resources, {
    subscribe: true,
  });
  let { resources } = await watcher.rpc('resources/list');
  let guideUri = resources.find((entry) => /^robla:\/\/guide\/[^/]+$/.test(entry.uri)).uri;
  await watcher.rpc('resources/subscribe', {
    uri: guideUri,
  });
  let events = await watcher.listen();
  let own = await writer.listen();
  await watcher.call('robla_guide');

  await personWrites('snapshot.take', {
    label: 'by the person',
  });
  let updated = await events.next((message) => message.method === 'notifications/resources/updated');
  assert.equal(updated.params.uri, guideUri);
  let logged = await events.next((message) => message.method === 'notifications/message' && message.params.data.by === 'person');
  assert.equal(logged.params.data.event, 'workspace.changed');
  assert.equal(logged.params.data.command, 'snapshot.take');

  await writer.call('robla_workspace_get');
  assert.equal((await writer.call('robla_snapshot_take', {
    label: 'by an agent',
  })).error, null);
  let byAgent = await events.next((message) => message.method === 'notifications/message' && message.params.data.by === 'agent');
  let { value: guide } = await watcher.call('robla_guide');
  assert.equal(byAgent.params.data.revision, guide.revision);
  // A client that shows no notifications learns the same from its next guide.
  assert.deepEqual(guide.changesSinceYourRead.map(({ by, command }) => `${by} ${command}`), [
    'person snapshot.take',
    'agent snapshot.take',
  ]);
  assert.equal((await writer.call('robla_guide')).value.changesSinceYourRead, undefined, 'a writer is not told of its own write');
  assert.ok(!own.received.some((message) => message.params?.data?.by === 'agent'), 'a writer is not told of its own write');
  events.close();
  own.close();
});

test('the event stream needs the token and a session', async () => {
  let status = (headers) => fetch(mcpUrl, {
    headers: {
      accept: 'text/event-stream',
      ...headers,
    },
  }).then((response) => response.status);
  assert.equal(await status({}), 401);
  assert.equal(await status({
    authorization: `Bearer ${token}`,
  }), 400);
});
