// The reverse harness: what robla tells an agent about a character folder before it acts. The stages with their
// status and tools, the stage to work on, the next actions an agent may take (from the open issues: recorded issues,
// base-level gaps, blocking findings and the workflow) apart from what waits for a person or the owner, the stage's
// catalog items, the skill text they cite and the rules every agent keeps. Built from the same commands and tool
// definitions the editor runs, so a person in the editor and an agent read one state.

import { STAGES } from './catalog.js';
import { createUiTools } from './editor/editor-ui-tools.js';
import { PERFORM_TOOLS } from './editor/perform-tools.js';
import { createKnowledgeReader } from './knowledge.js';
import { toolName } from './tool-names.js';

const STAGE_DONE = 'PASSED';
const NEXT_LIMIT = 10;

export const GUIDE_RULES = [
  'Read before you write: a write is based on the workspace revision this session last read; when it changed (a person or another agent wrote), read again (robla_workspace_get, robla_guide or the guide resource) and redo the change on the new state.',
  'Choosing in the editor only previews; the write tools change avatar.workspace.json, and the person sees each change at once.',
  'A waiver you record stays proposed: only a person grants it (or declines it), never the one who proposed it, in the editor. Never ask a person to let you grant one.',
  'Overrides: read them with robla_overrides_get and save with its revision as base; a save on an older base is refused and kept as a draft (robla_history_list resume.drafts). Merge with robla_history_recover, never by saving an old object again.',
  'Every write is recorded in the folder\'s history with who made it (robla_history_list); undo only your own changes (robla_history_undo), which leaves later changes by others in place. Who acted is a local label of the request, not a verified identity.',
  'Quality: robla_quality_review tells each variant\'s acceptance apart from its outstanding checks and their waivers; robla_quality_mask shows a check\'s problem pixels. A person hands off findings from the canvas (robla_handoff_list, with the frame in frameFile): work on them, then robla_handoff_respond with what you did; only a person accepts or reopens a handoff.',
  'Judge variants yourself (robla_variant_judge) after looking at them (robla_ui_capture, passports, findings): your judgements are recorded as an agent\'s and a person can overrule them. The S7 verdict is the owner\'s: set S7 to AWAITING_OWNER when the avatar is complete; what waits for a person or the owner is listed apart from your next actions.',
  'Plan each character and scene branch with robla_production_plan. Inspect unresolved decisions with robla_production_graph. Use robla_production_prepare before generation. Send those exact inputs in order in a new conversation per branch or resume the returned conversation for corrections. Inventory the new variant. Record actual input digests, prompt and conversation with robla_production_record. Compare to the master before judgement. A blocked branch does not stop independent work.',
  'The rig follows the master: leave out a part the master does not show and list it in the avatar\'s absent; never add one. Every avatar meets the base standard, whatever its style: the speech states, the base emotions, blink, breath and a mouth that moves as its declared mouthMechanics allow (a realistic human declares anatomical, a mechanical robot jaw), plus the workspace criteria. Before asking for the owner\'s review, read robla_base_report (standard) and robla_issues_list: no criterion missing, and each open issue settled or stated.',
  'Interface tools (robla_ui_*) act on the editor page a person has open; without one they answer that the page is closed.',
  'For an interactive human bust use robla_portrait_plan after inventory. ' +
    'Keep artwork on the production graph. Read robla_portrait_status before computing derived ' +
    'files. Save the exact input revision and record existing jobs with robla_portrait_record. ' +
    'Track a separate run with robla_portrait_observe. Never resubmit a waiting job. ' +
    'In the Portrait view, run robla_ui_portrait_rehearse, inspect the Strain overlay and ' +
    'verify the saved trace with robla_portrait_rehearse. ' +
    'Evidence does not constitute owner approval.',
  'Stop only the processes you started, by their pid; never kill by name or pattern (pkill, killall): other work on the machine runs the same programs.',
];

let defaultKnowledge = createKnowledgeReader();

/**
 * Every tool an agent is offered with the stages it serves (none: every stage), from the tools' own definitions: the
 * endpoint's commands but the person-only ones, the interface tools and the live avatar's performance.
 *
 * @param {{ commands: () => Array<{ name: string, person: boolean, stages: string[] }> }} endpoint
 * @returns {Array<{ name: string, stages: string[] }>}
 */
export function agentTools(endpoint) {
  return [
    ...endpoint.commands().filter((command) => !command.person).map((command) => ({
      name: toolName(command.name),
      stages: command.stages,
    })),
    ...[...createUiTools(/** @type {any} */ ({})), ...PERFORM_TOOLS].map((tool) => ({
      name: tool.name,
      stages: tool.stages ?? [],
    })),
  ];
}

/**
 * The guide for one character folder, read through its command endpoint as an agent.
 *
 * @param {{ run: (name: string, input: unknown, request: { actor: 'agent' }) => { status: number, body: any },
 *   commands: () => Array<{ name: string, person: boolean, stages: string[] }> }} endpoint
 * @param {Object} [options]
 * @param {string} [options.stage] a stage to explain instead of the current one
 * @param {ReturnType<typeof createKnowledgeReader>} [options.knowledge] reads the skill text a catalog item cites
 */
export function buildGuide(endpoint, { stage, knowledge = defaultKnowledge } = {}) {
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
  let tools = agentTools(endpoint);
  let offered = new Set(tools.map((tool) => tool.name));
  let toolsOf = (id) => tools.filter((tool) => tool.stages.includes(id)).map((tool) => tool.name);
  let stages = Object.entries(STAGES).map(([id, title]) => ({
    id,
    title,
    status: workspace.stages?.[id]?.status ?? 'NOT_STARTED',
    note: workspace.stages?.[id]?.note ?? '',
    tools: toolsOf(id),
  }));
  let current = stage ?? (stages.find((entry) => entry.status !== STAGE_DONE) ?? stages[0]).id;
  let catalog = read('catalog.search', {
    stage: current,
  }).result.map(({ id }) => read('catalog.get', {
    id,
  }).result);
  let references = new Map(catalog.flatMap((item) => item.knowledge ?? []).map((reference) => [
    `${reference.doc}#${reference.anchor}`,
    reference,
  ]));
  let issues = found ? read('issues.list', {
    resolved: true,
  }).result : null;
  let advice = issues ? issues.issues.map((issue) => ({
    kind: issue.kind,
    ...(issue.id ? { id: issue.id } : {}),
    target: issue.subject,
    reason: issue.message,
    action: issue.action,
    who: issue.who,
    tool: issue.who === 'agent' && offered.has(toolName(issue.action)) ? toolName(issue.action) : null,
  })) : [
    {
      kind: 'workflow',
      target: 'the folder',
      reason: 'no workspace yet: add master.png (and candidates/, layers/) to the folder, then build the workspace',
      action: 'workspace.inventory',
      who: 'agent',
      tool: toolName('workspace.inventory'),
    },
  ];
  let next = advice.filter((entry) => entry.who === 'agent');
  let portrait = found?.portrait ? read('portrait.status', {}).result : null;
  return {
    ...(portrait ? {
      portrait: {
        next: portrait.next,
        observations: portrait.observations,
        waiting: portrait.steps.filter(row => portrait.waiting.includes(row.slot)),
        evidenceComplete: portrait.evidenceComplete,
      },
    } : {}),
    folder: workspace.name ?? workspace.id ?? null,
    revision,
    stage: stages.find((entry) => entry.id === current),
    stages,
    baseLevelMet: issues?.baseLevelMet ?? null,
    next: next.slice(0, NEXT_LIMIT),
    nextTotal: next.length,
    waiting: advice.filter((entry) => entry.who !== 'agent'),
    resolvedIssues: issues?.resolved.length ?? 0,
    resume: read('history.list', { limit: 5 }).result.resume,
    handoffs: read('handoff.list', { state: 'open' }).result.open,
    catalog: catalog.map((item) => ({
      id: item.id,
      version: item.itemVersion,
      kind: item.kind,
      status: item.status,
      title: item.title,
      summary: item.summary,
      severity: item.severity ?? null,
      knowledge: (item.knowledge ?? []).map(({ doc, anchor }) => ({
        doc,
        anchor,
      })),
    })),
    skills: [...references.values()].map(knowledge),
    tools: {
      stage: toolsOf(current),
      any: tools.filter((tool) => !tool.stages.length).map((tool) => tool.name),
    },
    rules: GUIDE_RULES,
  };
}
