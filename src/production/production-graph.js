// A branch describes the work before a file exists. A receipt belongs to one immutable result.
// Source slots cover the whole shot, including scenery, reference guides and non-rendered maps.
export const DECISIONS = [
  'silhouette',
  'overlap',
  'joints',
  'maps',
  'shadows',
  'depth',
  'framing',
];

export const INPUT_ROLES = [
  'pose',
  'material',
  'light',
  'guide',
  'mask',
];

export const PART_KINDS = [
  'character',
  'scene',
  'map',
  'guide',
  'shadow',
];

const ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const validId = (value) => text(value) && ID.test(value) && !Object.hasOwn(Object.prototype, value);
const digest = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const edgeKey = ({ role, slot }) => role + ':' + slot;
const selected = (workspace, slot) => {
  let source = workspace.slots[slot];
  return source?.variants[source.selected];
};

function checkEdges(edges, recorded) {
  if (!Array.isArray(edges)) throw new Error('A branch needs an input list');
  let keys = new Set();
  for (let edge of edges) {
    if (!INPUT_ROLES.includes(edge?.role) || !validId(edge.slot)) {
      throw new Error('Invalid input role or slot');
    }
    if (keys.has(edgeKey(edge))) throw new Error('Repeated input ' + edgeKey(edge));
    if (recorded && (!validId(edge.variant) || !digest(edge.sha256))) {
      throw new Error('Missing input variant or digest');
    }
    keys.add(edgeKey(edge));
  }
}

/** Also called on history restore, so a malformed or cyclic plan never reaches the walker. */
export function validateGraph(workspace) {
  let graph = workspace.graph ?? {};
  if (typeof graph !== 'object' || Array.isArray(graph)) throw new Error('Expected branches by slot');
  let conversations = new Map();
  for (let entry of workspace.conversations ?? []) {
    if (!validId(entry?.id) || !validId(entry.slot) || conversations.has(entry.id)) {
      throw new Error('Invalid generator conversation');
    }
    checkEdges(entry.inputs, true);
    conversations.set(entry.id, entry);
  }
  let visiting = new Set();
  let visited = new Set();
  let visit = (slot) => {
    if (visited.has(slot) || !Object.hasOwn(graph, slot)) return;
    if (visiting.has(slot)) throw new Error('Cyclic input through ' + slot);
    let node = graph[slot];
    if (!validId(slot) || slot === 'master' || !PART_KINDS.includes(node?.kind)) {
      throw new Error('Invalid production branch ' + slot);
    }
    if (!node.decisions || typeof node.decisions !== 'object' || Array.isArray(node.decisions)) {
      throw new Error('Missing breakdown for ' + slot);
    }
    for (let [key, note] of Object.entries(node.decisions)) {
      if (!DECISIONS.includes(key) || typeof note !== 'string') {
        throw new Error('Invalid decision ' + key);
      }
    }
    checkEdges(node.inputs, false);
    for (let item of Object.values(workspace.slots?.[slot]?.variants ?? {})) {
      let receipt = item.generation;
      if (!receipt) continue;
      let thread = conversations.get(receipt.conversation);
      checkEdges(receipt.inputs, true);
      if (!thread || thread.slot !== slot || !sameInputs(thread.inputs, receipt.inputs)) {
        throw new Error('Invalid receipt for ' + slot);
      }
    }
    visiting.add(slot);
    for (let input of node.inputs) visit(input.slot);
    visiting.delete(slot);
    visited.add(slot);
  };
  for (let slot of Object.keys(graph)) visit(slot);
}

export function planPart(workspace, { slot, kind, inputs, decisions }) {
  let next = structuredClone(workspace);
  next.graph ??= {};
  if (!validId(slot)) throw new Error('Invalid slot');
  next.graph[slot] = {
    kind,
    inputs,
    decisions,
  };
  validateGraph(next);
  return next;
}

function openItems(node) {
  let missing = DECISIONS.filter((key) => !text(node.decisions[key]));
  if (node.inputs.filter((input) => input.role === 'pose').length !== 1) missing.push('one pose input');
  return missing;
}

function sameInputs(expected, actual) {
  return expected.length === actual.length && expected.every((edge, index) => {
    let input = actual[index];
    return edgeKey(edge) === edgeKey(input) && edge.variant === input.variant && edge.sha256 === input.sha256;
  });
}

/** Trace material, masks and light too, even if the immediate pose parent has not changed. */
export function inspectGraph(workspace) {
  validateGraph(workspace);
  let graph = workspace.graph ?? {};
  let branches = new Map();
  let inspect = (slot) => {
    if (branches.has(slot)) return branches.get(slot);
    let node = graph[slot];
    let open = openItems(node);
    let inputs = [];
    for (let edge of node.inputs) {
      let source = workspace.slots[edge.slot];
      let parent = selected(workspace, edge.slot);
      let dependency = graph[edge.slot] && inspect(edge.slot);
      let reason = '';
      if (!parent || source.missing) reason = 'missing';
      else if (parent.status !== 'accepted') reason = parent.status;
      else if (dependency?.stale[source.selected]) reason = 'out of date';
      else if (dependency?.open.length) reason = 'unresolved';
      if (reason) open.push(edgeKey(edge) + ' · ' + reason);
      inputs.push({
        role: edge.role,
        slot: edge.slot,
        variant: source?.selected,
        sha256: parent?.sha256,
      });
    }
    let stale = {};
    let slotInfo = workspace.slots[slot];
    for (let [id, item] of Object.entries(slotInfo?.variants ?? {})) {
      if (!item.generation) stale[id] = 'input evidence missing';
      else if (slotInfo.missing) stale[id] = 'file missing';
      else if (!sameInputs(inputs, item.generation.inputs)) stale[id] = 'source selection or inputs changed';
      else if (open.length) stale[id] = open.join(', ');
    }
    let previous = workspace.conversations?.find((entry) => entry.slot === slot && sameInputs(inputs, entry.inputs));
    let branch = {
      slot,
      ...node,
      inputs,
      open,
      stale,
      selected: slotInfo?.selected ?? null,
      conversation: previous?.id ?? null,
    };
    branches.set(slot, branch);
    return branch;
  };
  for (let slot of Object.keys(graph)) inspect(slot);
  return [...branches.values()];
}

export function readyBranch(workspace, slot) {
  let branch = inspectGraph(workspace).find((item) => item.slot === slot);
  if (!branch) throw new Error('Plan ' + slot + ' before generation');
  if (branch.open.length) throw new Error(slot + ': ' + branch.open.join(', '));
  return branch;
}

/** Confirm the files actually sent. A different set of references starts a separate conversation. */
export function recordGeneration(workspace, { slot, variant, sha256, inputs, conversation, prompt }) {
  let branch = readyBranch(workspace, slot);
  let result = workspace.slots[slot]?.variants[variant];
  if (!result || result.sha256 !== sha256) throw new Error('Inventory this exact result first');
  if (result.generation) throw new Error('Record a correction as a new variant');
  checkEdges(inputs, true);
  if (!sameInputs(branch.inputs, inputs)) throw new Error('Sent inputs differ from the accepted plan');
  if (!validId(conversation) || !text(prompt)) throw new Error('Missing conversation id or prompt');
  let next = structuredClone(workspace);
  next.conversations ??= [];
  if (branch.conversation) {
    if (branch.conversation !== conversation) throw new Error('Resume the conversation for ' + slot);
  } else {
    if (next.conversations.some((entry) => entry.id === conversation)) {
      throw new Error('Start a separate conversation for these inputs');
    }
    next.conversations.push({
      slot,
      id: conversation,
      inputs: branch.inputs,
    });
  }
  let passport = next.slots[slot].variants[variant];
  passport.generation = {
    conversation,
    prompt,
    inputs: branch.inputs,
  };
  let pose = branch.inputs.find((edge) => edge.role === 'pose');
  passport.parent = {
    slot: pose.slot,
    sha256: pose.sha256,
  };
  passport.status = 'candidate';
  return next;
}

export function staleGraphVariants(workspace) {
  let stale = [];
  for (let branch of inspectGraph(workspace)) {
    for (let [variant, reason] of Object.entries(branch.stale)) stale.push({
      slot: branch.slot,
      variant,
      reason,
    });
  }
  return stale;
}
