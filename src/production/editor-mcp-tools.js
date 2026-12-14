// What the editor offers an agent over MCP: the same tools the editor page registers through WebMCP, from the same
// sources, plus the reverse-harness guide. Command tools come from the command endpoints of each kind of workspace,
// character and scene (the lists the page gets in /editor.json), and run in this server, so an agent and the person at the editor share one writer and
// one revision check. Interface tools come from editor-ui-tools.js, defined once; they run in the open editor page,
// reached through the page relay. Person-only commands are never offered. The guide is also a resource per workspace
// and per stage, which a client may subscribe to (editor-mcp.js tells it when the workspace changes).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { STAGES } from './catalog.js';
import { buildGuide, GUIDE_RULES } from './editor-guide.js';
import { createUiTools } from './editor/editor-ui-tools.js';
import { PERFORM_TOOLS } from './editor/perform-tools.js';
import { toolName } from './tool-names.js';

const SKILL_FILE = fileURLToPath(new URL('../../skills/robla/SKILL.md', import.meta.url));
const GUIDE_TOOL = 'robla_guide';
const GUIDE_URI = 'robla://guide/';
const SKILL_URI = 'robla://skill/robla';
/** How many recent writes per workspace a guide can report. */
const RECENT_CHANGES = 50;
const BRIEF_PROMPT = 'robla_stage_brief';
const READ_HINT = 'Read the workspace again (robla_workspace_get or robla_guide), then redo the change on the state you read.';

/** Commands whose answer is the state an agent bases its next write on. */
const STATE_READS = new Set([
  'workspace.get',
  'scene.get',
]);
/** What each kind of workspace is, for the tools' input descriptions. */
const KIND_NOUNS = {
  character: 'character folder',
  scene: 'scene folder',
};

/**
 * @typedef {Object} McpWorkspace
 * @property {string} id
 * @property {string} folder
 * @property {ReturnType<typeof import('./editor-endpoint.js').createCommandEndpoint>
 *   | ReturnType<typeof import('./scene-endpoint.js').createSceneEndpoint>} endpoint
 */

/**
 * @typedef {Object} McpSession
 * @property {string} id
 * @property {Map<string, string>} revisions the workspace revision this session last read, per workspace id
 */

/**
 * @param {unknown} value
 * @param {Record<string, unknown>} [structured]
 */
function textResult(value, structured) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(value, null, 2),
      },
    ],
    ...(structured ? { structuredContent: structured } : {}),
  };
}

/**
 * @param {string} message
 */
function errorResult(message) {
  return {
    content: [
      {
        type: 'text',
        text: message,
      },
    ],
    isError: true,
  };
}

/**
 * A page tool's answer as MCP content: screenshots as images, everything else as JSON text.
 *
 * @param {any} answer
 */
function pageResult(answer) {
  let image = typeof answer?.dataUrl === 'string' ? /^data:([^;]+);base64,(.*)$/.exec(answer.dataUrl) : null;
  if (!image) return textResult(answer ?? null);
  let { dataUrl, ...about } = answer;
  return {
    content: [
      {
        type: 'image',
        mimeType: image[1],
        data: image[2],
      },
      {
        type: 'text',
        text: JSON.stringify(about),
      },
    ],
  };
}

/**
 * @param {McpWorkspace[]} workspaces
 * @param {{ attached: boolean, call: (name: string, input: Record<string, unknown>) => Promise<unknown> }} relay
 * @param {{ knowledge?: ReturnType<typeof import('./knowledge.js').createKnowledgeReader> }} [options] reads the skill
 *   text the guide cites
 */
export function createMcpCatalog(workspaces, relay, { knowledge } = {}) {
  /** @param {string} kind */
  let ofKind = (kind) => workspaces.filter((entry) => entry.endpoint.kind === kind);
  let characters = ofKind('character');
  let ids = characters.map((entry) => entry.id);
  /** @param {McpWorkspace[]} list */
  let inputFor = (list) => ({
    workspace: {
      type: 'string',
      enum: list.map((entry) => entry.id),
      description: `The ${[...new Set(list.map((entry) => KIND_NOUNS[entry.endpoint.kind]))].join(' or ')} to act on, by workspace id (default ${list[0].id})`,
    },
  });
  let workspaceInput = characters.length ? inputFor(characters) : {};

  /**
   * @param {Record<string, unknown>} input
   * @param {McpWorkspace[]} [list] the workspaces of the tool's kind
   */
  let pick = (input, list = characters) => {
    let { workspace: id, ...rest } = input ?? {};
    let workspace = id ? list.find((entry) => entry.id === id) : list[0];
    if (!workspace) throw new Error(`no workspace ${id}; the workspaces are ${list.map((entry) => entry.id).join(', ')}`);
    return {
      workspace,
      rest,
    };
  };

  // A command every kind offers (the history) is one tool over the workspaces of all of them.
  let byName = new Map();
  for (let kind of new Set(workspaces.map((entry) => entry.endpoint.kind))) {
    let list = ofKind(kind);
    for (let command of list[0].endpoint.commands().filter((entry) => !entry.person)) {
      let known = byName.get(command.name);
      byName.set(command.name, known ? {
        ...known,
        list: [
          ...known.list,
          ...list,
        ],
      } : {
        ...command,
        list,
      });
    }
  }
  let commands = [...byName.values()];

  /**
   * The guide of a workspace for this session, which then bases its writes on the revision it read.
   *
   * @param {McpWorkspace} workspace
   * @param {McpSession} session
   * @param {string} [stage]
   */
  let guideFor = (workspace, session, stage) => {
    let guide = buildGuide(workspace.endpoint, {
      stage,
      knowledge,
    });
    let read = session.revisions.get(workspace.id);
    session.revisions.set(workspace.id, guide.revision);
    return {
      workspace: workspace.id,
      ...guide,
      ...(read && read !== guide.revision ? { changesSinceYourRead: changesSince(workspace.id, read, session.id) } : {}),
    };
  };

  /** @type {Map<string, Array<import('./editor-mcp.js').WorkspaceChange & { revision: string, at: string }>>} */
  let changes = new Map();

  /**
   * The writes of others after a revision a session read, oldest first (all the recent ones when it is older).
   *
   * @param {string} workspace
   * @param {string} revision
   * @param {string} session
   */
  let changesSince = (workspace, revision, session) => {
    let log = changes.get(workspace) ?? [];
    return log.slice(log.findIndex((entry) => entry.revision === revision) + 1)
      .filter((entry) => entry.session !== session)
      .map(({ by, command, revision: after, at }) => ({
        by,
        command,
        revision: after,
        at,
      }));
  };

  /** @type {Array<{ name: string, description: string, inputSchema: any, annotations: object, call: (input: any, session: McpSession) => Promise<any> | any }>} */
  let tools = [
    ...(characters.length ? [{
      name: GUIDE_TOOL,
      description: 'Start here. Where a character folder stands and what to do next: the workspace revision (and the writes of others since your last read), the stages with their status and tools, the stage to work on, the base level (the avatar criteria of the base standard), your next actions (open issues, base-standard gaps, blocking findings and the workflow, each with its tool when one settles it), what waits for a person or the owner, the stage\'s catalog items and the skill text they cite (or where to read it), the tools of that stage and the rules every agent keeps. Pass stage to read another stage\'s guide.',
      inputSchema: {
        type: 'object',
        properties: {
          ...workspaceInput,
          stage: {
            type: 'string',
            description: 'A stage id (S1-S8) to explain instead of the current one',
          },
        },
      },
      annotations: {
        readOnlyHint: true,
      },
      call: (input, session) => {
        let { workspace, rest } = pick(input);
        return textResult(guideFor(workspace, session, /** @type {string | undefined} */ (rest.stage)));
      },
    }] : []),
    ...commands.map((command) => ({
      name: toolName(command.name),
      description: command.description,
      inputSchema: {
        ...command.input,
        properties: {
          ...command.input.properties,
          ...inputFor(command.list),
        },
      },
      annotations: {
        readOnlyHint: !command.write,
      },
      call: (input, session) => {
        let { workspace, rest } = pick(input, command.list);
        let { status, body } = workspace.endpoint.run(command.name, rest, {
          actor: 'agent',
          revision: session.revisions.get(workspace.id) ?? null,
          via: 'mcp',
          session: session.id,
        });
        if (body.conflict) return errorResult(`${body.error}\n${JSON.stringify({ conflict: body.conflict }, null, 2)}`);
        if (status === 412 || status === 428) return errorResult(`${body.error}. ${READ_HINT}`);
        if (status !== 200) return errorResult(body.error);
        if (command.write || STATE_READS.has(command.name)) session.revisions.set(workspace.id, body.revision);
        if (command.write) {
          catalog.onWrite(workspace.id, body.revision, {
            by: 'agent',
            command: command.name,
            session: session.id,
          });
        }
        // A client that reads only the structured content gets the result there too.
        return textResult(body.result, {
          workspace: workspace.id,
          revision: body.revision,
          result: body.result,
        });
      },
    })),
    ...[...createUiTools(/** @type {any} */ ({})), ...PERFORM_TOOLS].map(({ name, description, inputSchema, readOnly }) => ({
      name,
      description: `${description} Acts on the editor page a person has open.`,
      inputSchema,
      annotations: {
        readOnlyHint: Boolean(readOnly),
      },
      call: async (input) => {
        // A page that is reloading is waited for (editor-relay.js); only a page that stays closed is an error.
        let answer = await relay.call(name, input ?? {}).catch((error) => {
          if (relay.attached) throw error;
          return null;
        });
        if (answer === null && !relay.attached) return errorResult('No editor page is open. Ask the person to open the editor URL in a browser, or use the command tools, which need no page.');
        return pageResult(answer);
      },
    })),
  ];

  let resources = () => [
    ...characters.flatMap((workspace) => [
      {
        uri: `${GUIDE_URI}${workspace.id}`,
        name: `guide-${workspace.id}`,
        title: `Guide for ${workspace.id}`,
        description: `The ${GUIDE_TOOL} answer for ${workspace.folder}, at its current stage; subscribe to hear when the workspace changes`,
        mimeType: 'application/json',
      },
      ...Object.entries(STAGES).map(([stage, title]) => ({
        uri: `${GUIDE_URI}${workspace.id}/${stage}`,
        name: `guide-${workspace.id}-${stage}`,
        title: `${stage} ${title}: guide for ${workspace.id}`,
        description: `The ${GUIDE_TOOL} answer for stage ${stage} of ${workspace.folder}: its tools, catalog items and skill text`,
        mimeType: 'application/json',
      })),
    ]),
    {
      uri: SKILL_URI,
      name: 'skill-robla',
      title: 'Robla skill',
      description: 'The robla skill the catalog items cite: stages, catalog, decisions and conventions',
      mimeType: 'text/markdown',
    },
  ];

  let resourceTemplates = [
    {
      uriTemplate: `${GUIDE_URI}{workspace}/{stage}`,
      name: 'guide-stage',
      title: 'Guide for a stage',
      description: `The ${GUIDE_TOOL} answer for a stage (S1-S8) of a workspace (${ids.join(', ')})`,
      mimeType: 'application/json',
    },
  ];

  /**
   * A guide resource's workspace and stage, or null.
   *
   * @param {string} uri
   */
  let guideTarget = (uri) => {
    let match = new RegExp(`^${GUIDE_URI}([^/]+)(?:/(S\\d))?$`).exec(String(uri));
    let workspace = match && characters.find((entry) => entry.id === match[1]);
    if (!workspace || (match[2] && !Object.hasOwn(STAGES, match[2]))) return null;
    return {
      workspace,
      stage: match[2],
    };
  };

  /**
   * A resource's content; reading a guide sets the revision this session bases its writes on.
   *
   * @param {string} uri
   * @param {McpSession} session
   * @returns {{ mimeType: string, text: string } | null}
   */
  let readResource = (uri, session) => {
    if (uri === SKILL_URI) {
      return {
        mimeType: 'text/markdown',
        text: readFileSync(SKILL_FILE, 'utf8'),
      };
    }
    let target = guideTarget(uri);
    if (!target) return null;
    return {
      mimeType: 'application/json',
      text: JSON.stringify(guideFor(target.workspace, session, target.stage), null, 2),
    };
  };

  let prompts = [
    {
      name: BRIEF_PROMPT,
      title: 'Work on the current stage',
      description: 'A brief to work on a character folder\'s current stage (or a given one) with the editor\'s tools',
      arguments: [
        {
          name: 'workspace',
          description: `Workspace id (${ids.join(', ')})`,
          required: false,
        },
        {
          name: 'stage',
          description: 'Stage id (S1-S8)',
          required: false,
        },
      ],
    },
  ];

  /**
   * @param {string} name
   * @param {Record<string, string>} args
   */
  let getPrompt = (name, args = {}) => {
    if (name !== BRIEF_PROMPT) return null;
    let { workspace } = pick(args);
    let guide = buildGuide(workspace.endpoint, {
      stage: args.stage || undefined,
      knowledge,
    });
    let text = [
      `Work on stage ${guide.stage.id} (${guide.stage.title}) of the character folder ${workspace.id}.`,
      `Call ${GUIDE_TOOL} with workspace "${workspace.id}" first: it sets the revision your writes are based on. Follow its next actions with the tools it names.`,
      `Tools of this stage: ${guide.tools.stage.join(', ') || 'none'}; at every stage: ${guide.tools.any.join(', ')}.`,
      `Base level met: ${guide.baseLevelMet ?? 'unknown (no packed avatar)'}.`,
      'Next actions:',
      ...(guide.next.length ? guide.next.map((entry) => `- ${entry.target}: ${entry.reason} -> ${entry.tool ?? entry.action}`) : ['- none']),
      ...(guide.waiting.length ? [
        'Waiting for a person or the owner (not yours to do):',
        ...guide.waiting.map((entry) => `- ${entry.who}: ${entry.target}: ${entry.reason}`),
      ] : []),
      'Skill text this stage cites:',
      ...guide.skills.map((entry) => `### ${entry.doc} ${entry.anchor}\n${entry.text ?? entry.read}`),
      'Rules:',
      ...GUIDE_RULES.map((rule) => `- ${rule}`),
    ].join('\n');
    return {
      description: `Stage ${guide.stage.id} of ${workspace.id}`,
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text,
          },
        },
      ],
    };
  };

  let catalog = {
    tools,
    resources,
    resourceTemplates,
    readResource,
    /** Whether a URI names a resource of this catalog. */
    knowsResource: (/** @type {string} */ uri) => uri === SKILL_URI || Boolean(guideTarget(uri)),
    /**
     * Keep a write in the recent changes a guide reports to the sessions that read before it.
     *
     * @param {string} workspace
     * @param {string} revision
     * @param {import('./editor-mcp.js').WorkspaceChange} change
     */
    recordChange: (workspace, revision, change) => {
      if (!changes.has(workspace)) changes.set(workspace, []);
      let log = changes.get(workspace);
      log.push({
        ...change,
        revision,
        at: new Date().toISOString(),
      });
      log.splice(0, log.length - RECENT_CHANGES);
    },
    /** The guide resource of a workspace. */
    guideUri: (/** @type {string} */ workspace) => `${GUIDE_URI}${workspace}`,
    prompts,
    getPrompt,
    /** Called after every write an agent makes here; the server tells the open pages. */
    onWrite: (/** @type {string} */ workspace, /** @type {string} */ revision, /** @type {import('./editor-mcp.js').WorkspaceChange} */ change) => {},
    instructions: [
      `Robla production editor for the character folders ${ids.join(', ') || 'none'}. A person may have the same folders open in the editor; you share their state.`,
      ...(ofKind('scene').length ? [`Scene folders: ${ofKind('scene').map((entry) => entry.id).join(', ')}. Read one with robla_scene_get (it sets the revision your writes are based on), change the document and save it whole with robla_scene_save.`] : []),
      `Call ${GUIDE_TOOL} first: it tells you the stage to work on, the next actions and the tools for them.`,
      `When a workspace changes, the editor tells connected sessions on their event stream: notifications/resources/updated for a subscribed ${GUIDE_URI}<workspace> resource and a notifications/message entry (workspace.changed). Read the guide again before building on the old state.`,
      ...GUIDE_RULES,
    ].join('\n'),
  };
  return catalog;
}
