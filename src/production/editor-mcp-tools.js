// What the editor offers an agent over MCP: the same tools the editor page registers through WebMCP, from the same
// sources, plus the reverse-harness guide. Command tools come from each workspace's command endpoint (the list the
// page gets in /editor.json) and run in this server, so an agent and the person at the editor share one writer and
// one revision check. Interface tools come from editor-ui-tools.js, defined once; they run in the open editor page,
// reached through the page relay. Person-only commands are never offered.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { buildGuide, GUIDE_RULES } from './editor-guide.js';
import { createUiTools } from './editor/editor-ui-tools.js';
import { PERFORM_TOOLS } from './editor/perform-tools.js';
import { toolName } from './tool-names.js';

const SKILL_FILE = fileURLToPath(new URL('../../skills/robla/SKILL.md', import.meta.url));
const GUIDE_TOOL = 'robla_guide';
const BRIEF_PROMPT = 'robla_stage_brief';
const READ_HINT = 'Read the workspace again (robla_workspace_get or robla_guide), then redo the change on the state you read.';

/** Commands whose answer is the state an agent bases its next write on. */
const STATE_READS = new Set([
  'workspace.get',
]);

/**
 * @typedef {Object} McpWorkspace
 * @property {string} id
 * @property {string} folder
 * @property {ReturnType<typeof import('./editor-endpoint.js').createCommandEndpoint>} endpoint
 */

/**
 * @typedef {Object} McpSession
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
 */
export function createMcpCatalog(workspaces, relay) {
  let ids = workspaces.map((entry) => entry.id);
  let workspaceInput = {
    workspace: {
      type: 'string',
      enum: ids,
      description: `The character folder to act on, by workspace id (default ${ids[0]})`,
    },
  };

  /**
   * @param {Record<string, unknown>} input
   */
  let pick = (input) => {
    let { workspace: id, ...rest } = input ?? {};
    let workspace = id ? workspaces.find((entry) => entry.id === id) : workspaces[0];
    if (!workspace) throw new Error(`no workspace ${id}; the workspaces are ${ids.join(', ')}`);
    return {
      workspace,
      rest,
    };
  };

  let commands = workspaces[0].endpoint.commands().filter((command) => !command.person);

  /** @type {Array<{ name: string, description: string, inputSchema: any, annotations: object, call: (input: any, session: McpSession) => Promise<any> | any }>} */
  let tools = [
    {
      name: GUIDE_TOOL,
      description: 'Start here. Where a character folder stands and what to do next: the stages with their status, the stage to work on, the ranked next actions with the tool for each, the stage\'s catalog items with the skill text they cite, the tools of that stage and the rules every agent keeps. Pass stage to read another stage\'s guide.',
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
        let guide = buildGuide(workspace.endpoint, {
          stage: /** @type {string | undefined} */ (rest.stage),
        });
        session.revisions.set(workspace.id, guide.revision);
        return textResult({
          workspace: workspace.id,
          ...guide,
        });
      },
    },
    ...commands.map((command) => ({
      name: toolName(command.name),
      description: command.description,
      inputSchema: {
        ...command.input,
        properties: {
          ...command.input.properties,
          ...workspaceInput,
        },
      },
      annotations: {
        readOnlyHint: !command.write,
      },
      call: (input, session) => {
        let { workspace, rest } = pick(input);
        let { status, body } = workspace.endpoint.run(command.name, rest, {
          actor: 'agent',
          revision: session.revisions.get(workspace.id) ?? null,
        });
        if (status === 412 || status === 428) return errorResult(`${body.error}. ${READ_HINT}`);
        if (status !== 200) return errorResult(body.error);
        if (command.write || STATE_READS.has(command.name)) session.revisions.set(workspace.id, body.revision);
        if (command.write) catalog.onWrite(workspace.id, body.revision);
        return textResult(body.result, {
          workspace: workspace.id,
          revision: body.revision,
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
        if (!relay.attached) return errorResult('No editor page is open. Ask the person to open the editor URL in a browser, or use the command tools, which need no page.');
        return pageResult(await relay.call(name, input ?? {}));
      },
    })),
  ];

  let resources = () => [
    ...workspaces.map((workspace) => ({
      uri: `robla://guide/${workspace.id}`,
      name: `guide-${workspace.id}`,
      title: `Guide for ${workspace.id}`,
      description: `The ${GUIDE_TOOL} answer for ${workspace.folder}`,
      mimeType: 'application/json',
    })),
    {
      uri: 'robla://skill/robla',
      name: 'skill-robla',
      title: 'Robla skill',
      description: 'The robla skill the catalog items cite: stages, catalog, decisions and conventions',
      mimeType: 'text/markdown',
    },
  ];

  /**
   * @param {string} uri
   */
  let readResource = (uri) => {
    if (uri === 'robla://skill/robla') return readFileSync(SKILL_FILE, 'utf8');
    let id = /^robla:\/\/guide\/(.+)$/.exec(uri)?.[1];
    let workspace = workspaces.find((entry) => entry.id === id);
    if (!workspace) return null;
    return JSON.stringify(buildGuide(workspace.endpoint), null, 2);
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
    });
    let text = [
      `Work on stage ${guide.stage.id} (${guide.stage.title}) of the character folder ${workspace.id}.`,
      `Call ${GUIDE_TOOL} with workspace "${workspace.id}" first and follow its next actions with the tools it names.`,
      `Tools of this stage: ${guide.tools.stage.join(', ') || 'none'}.`,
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
    readResource,
    prompts,
    getPrompt,
    /** Called after every write an agent makes here; the server tells the open pages. */
    onWrite: (/** @type {string} */ workspace, /** @type {string} */ revision) => {},
    instructions: [
      `Robla production editor for the character folders ${ids.join(', ')}. A person may have the same folders open in the editor; you share their state.`,
      `Call ${GUIDE_TOOL} first: it tells you the stage to work on, the next actions and the tools for them.`,
      ...GUIDE_RULES,
    ].join('\n'),
  };
  return catalog;
}
