// The reverse harness: what robla tells an agent about a character folder before it acts. The stages with their
// status, the stage to work on, the ranked next actions, the stage's catalog items with the skill text they cite,
// the tools that belong to the stage and the rules every agent keeps. Built from the same commands the editor runs,
// so a person in the editor and an agent read one state.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { STAGES } from './catalog.js';
import { createProductionCommands } from './commands.js';
import { toolName } from './tool-names.js';

const SKILL_FILE = fileURLToPath(new URL('../../skills/robla/SKILL.md', import.meta.url));
const ROBLA_DOC = 'robla:skills/robla/SKILL.md';
const STAGE_DONE = 'PASSED';
const EXCERPT_LIMIT = 1200;
const NEXT_LIMIT = 10;

export const GUIDE_RULES = [
  'Read before you write: a write is based on the workspace revision this session last read; when it changed (a person or another agent wrote), read again (robla_workspace_get or robla_guide) and redo the change on the new state.',
  'Choosing in the editor only previews; the write tools change avatar.workspace.json, and the person sees each change at once.',
  'A waiver you record stays proposed: only a person grants it, in the editor. Never ask a person to let you grant one.',
  'Judge variants yourself (robla_variant_judge) after looking at them (robla_ui_capture, passports, findings): your judgements are recorded as an agent\'s and a person can overrule them. The S7 verdict is the owner\'s: set S7 to AWAITING_OWNER when the avatar is complete.',
  'Stages are guidance, not a sequence: only a stale or rejected parent blocks work on its children.',
  'The rig follows the master: leave out a part the master does not show and list it in the avatar\'s absent; never add one. Before asking for the owner\'s review, read robla_issues_list: every required mouth and emotion present (robla_base_report), and each open issue settled or stated.',
  'Interface tools (robla_ui_*) act on the editor page a person has open; without one they answer that the page is closed.',
  'Stop only the processes you started, by their pid; never kill by name or pattern (pkill, killall): other work on the machine runs the same programs.',
];

/** @type {string | null} */
let skillText = null;
/** The stage each command belongs to, from the production commands' own table. */
let commandStages = null;

/**
 * The skill text a catalog item cites: the line that names the anchor and the lines indented under it.
 *
 * @param {string} anchor
 */
export function skillExcerpt(anchor) {
  skillText ??= readFileSync(SKILL_FILE, 'utf8');
  let lines = skillText.split('\n');
  let start = lines.findIndex((line) => line.includes(anchor));
  if (start < 0) return null;
  let indent = (line) => line.length - line.trimStart().length;
  let base = indent(lines[start]);
  let end = start + 1;
  while (end < lines.length && lines[end].trim() && indent(lines[end]) > base) end += 1;
  return lines.slice(start, end).join('\n').slice(0, EXCERPT_LIMIT);
}

/**
 * @param {{ doc: string, anchor: string }} reference
 */
function knowledgeOf({ doc, anchor }) {
  return {
    doc,
    anchor,
    text: doc === ROBLA_DOC ? skillExcerpt(anchor) : null,
  };
}

/**
 * The guide for one character folder, read through its command endpoint as an agent.
 *
 * @param {{ run: (name: string, input: unknown, request: { actor: 'agent' }) => { status: number, body: any },
 *   commands: () => Array<{ name: string, person: boolean }> }} endpoint
 * @param {{ stage?: string }} [options] a stage to explain instead of the current one
 */
export function buildGuide(endpoint, { stage } = {}) {
  let read = (name, input = {}) => {
    let { status, body } = endpoint.run(name, input, {
      actor: 'agent',
    });
    if (status !== 200) throw new Error(body.error);
    return body;
  };
  let { result: found, revision } = read('workspace.get');
  let workspace = found ?? {
    stages: {},
  };
  let stages = Object.entries(STAGES).map(([id, title]) => ({
    id,
    title,
    status: workspace.stages?.[id]?.status ?? 'NOT_STARTED',
    note: workspace.stages?.[id]?.note ?? '',
  }));
  let current = stage ?? (stages.find((entry) => entry.status !== STAGE_DONE) ?? stages[0]).id;
  let catalog = read('catalog.search', {
    stage: current,
  }).result;
  commandStages ??= createProductionCommands().commands;
  let stageOf = commandStages;
  let offered = endpoint.commands().filter((command) => !command.person);
  let offeredNames = new Set(offered.map((command) => toolName(command.name)));
  let next = found ? read('stage.suggest').result : [
    {
      action: 'workspace.inventory',
      target: 'the folder',
      reason: 'no workspace yet: add master.png (and candidates/, layers/) to the folder, then build the workspace',
    },
  ];
  return {
    folder: workspace.name ?? workspace.id ?? null,
    revision,
    stage: stages.find((entry) => entry.id === current),
    stages,
    next: next.slice(0, NEXT_LIMIT).map((entry) => ({
      ...entry,
      tool: offeredNames.has(toolName(entry.action)) ? toolName(entry.action) : null,
    })),
    nextTotal: next.length,
    catalog: catalog.map(({ id }) => read('catalog.get', {
      id,
    }).result).map((item) => ({
      id: item.id,
      version: item.itemVersion,
      kind: item.kind,
      status: item.status,
      title: item.title,
      summary: item.summary,
      severity: item.severity ?? null,
      knowledge: (item.knowledge ?? []).map(knowledgeOf),
    })),
    tools: {
      stage: offered.filter((command) => stageOf[command.name]?.stage === current).map((command) => toolName(command.name)),
      any: offered.filter((command) => !stageOf[command.name]?.stage).map((command) => toolName(command.name)),
    },
    rules: GUIDE_RULES,
  };
}
