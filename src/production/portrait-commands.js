import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { canonicalizeJson, sha256Hex } from '../hash.js';
import { inspectGraph } from './production-graph.js';
import {
  JOB_STATES,
  PORTRAIT_STEPS,
  planPortrait,
  validPortraitPath,
  validatePortrait,
} from './portrait-plan.js';
import { portraitTargets, reviewMotion } from './portrait-rehearsal.js';

const digest = value => sha256Hex(canonicalizeJson(value));
const inProgress = state => state === 'queued' || state === 'running';

function readArtifact(folder, path) {
  if (!validPortraitPath(path)) throw new Error('Expected a relative result file under portrait/');
  let root = realpathSync(folder);
  let file = realpathSync(join(root, path));
  let storage = join(root, 'portrait');
  if (!file.startsWith(storage + sep) || !statSync(file).isFile()) {
    throw new Error('Result must be a project file');
  }
  let bytes = readFileSync(file);
  if (!bytes.length) throw new Error('Empty portrait result ' + path);
  return bytes;
}

function sourceStatus(workspace, branch, verify) {
  let slot = branch.slot;
  let source = workspace.slots[slot];
  let variant = source?.selected;
  let item = source?.variants[variant];
  let reason = branch.open.join(', ') || branch.stale[variant];
  let action = 'production.prepare';
  if (!reason && (!item || source.missing)) {
    reason = 'Missing source';
    if (!branch.kind) action = 'workspace.inventory';
  }
  if (!reason) {
    try {
      verify(item);
    } catch (error) {
      reason = error.message;
      action = 'workspace.inventory';
    }
  }
  if (!reason && item.status !== 'accepted') {
    reason = item.status;
    action = item.status === 'candidate' ? 'variant.judge' : 'variant.select';
  }
  return {
    slot,
    action: reason ? action : '',
    reason: reason ?? '',
    revision: reason ? null : digest({
      slot,
      variant,
      sha256: item.sha256,
      decisions: branch.decisions ?? {},
      inputs: branch.inputs,
    }),
  };
}

function inspectSources(folder, workspace, verifyFile) {
  let branches = inspectGraph(workspace);
  // A registered reference may come directly from inventory without a generator branch.
  let roots = new Set([
    'master',
  ]);
  for (let node of branches) {
    for (let edge of node.inputs) {
      if (!workspace.graph[edge.slot]) roots.add(edge.slot);
    }
  }
  let references = [
    ...roots,
  ].map(slot => ({
    slot,
    open: [],
    stale: {},
    inputs: [],
  }));
  let sources = new Map();
  let root = realpathSync(folder);
  for (let branch of references.concat(branches)) {
    let source = sourceStatus(workspace, branch, item => verifyFile(root, item));
    let parents = branch.inputs.map(edge => sources.get(edge.slot));
    let missing = parents.filter(parent => !parent?.revision);
    if (missing.length) {
      source.revision = null;
      source.reason = 'Check inputs of ' + branch.slot;
      source.action = '';
    } else if (source.revision) {
      source.revision = digest([
        source.revision,
        ...parents.map(parent => parent.revision),
      ]);
    }
    sources.set(branch.slot, source);
  }
  return sources;
}

function inspectStep(folder, step, current, inputs) {
  let blocked = inputs.filter(item => !item.revision).map(item => item.slot);
  let input = blocked.length ? null : digest({
    step,
    inputs: inputs.map(item => item.revision),
  });
  let record = current ?? null;
  let state = record?.state ?? 'pending';
  let reason = '';
  if (blocked.length) {
    state = 'blocked';
    reason = 'Needs ' + blocked.join(', ');
  } else if (record && record.input !== input) {
    state = 'stale';
    reason = 'Inputs changed';
  } else if (state === 'ready') {
    try {
      for (let file of record.files) {
        if (sha256Hex(readArtifact(folder, file.path)) !== file.sha256) {
          throw new Error('Changed result ' + file.path);
        }
      }
    } catch (error) {
      state = 'stale';
      reason = error.message;
    }
  }
  return {
    slot: step,
    state,
    reason,
    input,
    needs: inputs.map(item => item.slot),
    record,
    revision: state === 'ready' ? digest({
      input,
      files: record.files,
    }) : null,
  };
}

function inspectPortrait(folder, workspace, verifyFile) {
  if (!workspace?.portrait) return {
    planned: false,
  };
  validatePortrait(workspace);
  let sources = inspectSources(folder, workspace, verifyFile);
  let steps = new Map();
  for (let [
    step,
    dependencies,
  ] of Object.entries(PORTRAIT_STEPS)) {
    let inputs = dependencies.map(name => steps.get(name) ?? sources.get(name));
    let map = {
      expressions: 'expressionMap',
      hairMotion: 'hairMap',
      clothMotion: 'clothMap',
    }[step];
    if (map && sources.has(map)) inputs.push(sources.get(map));
    if (step === 'assembly') inputs.push(...sources.values());
    let current = workspace.portrait.results[step];
    steps.set(step, inspectStep(folder, step, current, inputs));
  }
  let rows = [
    ...steps.values(),
  ];
  let jobs = rows.filter(row => inProgress(row.state));
  let next = [
    ...sources.values(),
  ].filter(item => item.action);
  for (let row of rows) {
    if (row.revision || !row.input || jobs.includes(row)) continue;
    next.push({
      slot: row.slot,
      action: 'portrait.record',
      reason: row.reason || row.state,
    });
  }
  return {
    planned: true,
    sources: [
      ...sources.values(),
    ],
    steps: rows,
    observations: (workspace.portrait.observations ?? []).map(item => ({
      ...item,
      stale: item.input !== steps.get(item.step).input,
    })),
    next,
    waiting: jobs.map(row => row.slot),
    evidenceComplete: rows.every(row => Boolean(row.revision)),
  };
}

function rehearse(folder, path) {
  if (typeof path !== 'string' || !path.endsWith('.json')) {
    throw new Error('Supply a JSON trace in portrait/');
  }
  let data = JSON.parse(readArtifact(folder, path).toString('utf8'));
  return reviewMotion(data);
}

function receipt(folder, previous, args) {
  let {
    step,
    input,
    state,
    files = [],
    job = '',
    note = '',
  } = args;
  if (!previous?.input || previous.input !== input) {
    throw new Error('Missing or changed inputs for ' + step + '. Read portrait.status again.');
  }
  if (!JOB_STATES.includes(state) || !Array.isArray(files)
    || files.length > 64 || new Set(files).size !== files.length) {
    throw new Error('Invalid portrait result');
  }
  if (inProgress(previous.state)) {
    if (previous.record.job !== job) throw new Error('Resolve the active job first');
    if (previous.state === 'running' && state === 'queued') throw new Error('Job already running');
  }
  if (state === 'ready' && step === 'rehearsal') {
    let review = rehearse(folder, files[0]);
    if (review.missing.length || review.warningCount) {
      throw new Error('Review missing poses or jumps with portrait.rehearse first');
    }
  }
  if (state === 'ready' && (step === 'comparison' || step === 'tour')) {
    if (!note.trim() || !files.some(file => /\.(png|webp|jpg|mp4|webm)$/i.test(file))) {
      throw new Error('Supply a visual capture and review note for ' + step);
    }
  }
  return {
    input,
    state,
    job,
    note,
    files: files.map(path => ({
      path,
      sha256: sha256Hex(readArtifact(folder, path)),
    })),
  };
}

/**
 * @param {{ readWorkspace: Function, change: Function, verifyFile: Function }} services
 * @returns {Record<string, { stages: string[], description: string, run: Function }>}
 */
export function portraitCommands({
  readWorkspace,
  change,
  verifyFile,
}) {
  let stages = [
    'S3',
    'S4',
    'S5',
    'S6',
  ];
  let status = folder => inspectPortrait(folder, readWorkspace(folder), verifyFile);
  return {
    'portrait.plan': {
      stages: [
        'S2',
      ],
      description: 'Add the editable interactive bust plan, preserving existing branches and records.',
      run: ({
        folder,
      }) => change(folder, planPortrait).workspace.portrait,
    },
    'portrait.status': {
      stages,
      description: 'Recheck portrait input revisions, local files, external jobs and next actions.',
      run: ({
        folder,
      }) => status(folder),
    },
    'portrait.observe': {
      stages,
      description: 'Observe a known run without replacing a working result. Review output before recording it.',
      run: ({
        folder,
        step,
        job,
        input,
        state,
      }) => {
        let {
          workspace,
        } = change(folder, current => {
          let row = inspectPortrait(folder, current, verifyFile).steps?.find(item => item.slot === step);
          if (!row?.input || input !== row.input) throw new Error('Read current portrait inputs first');
          let observations = current.portrait.observations ??= [];
          let previous = observations.find(item => item.job === job);
          if (previous && (previous.step !== step || previous.input !== input)) {
            throw new Error('Job belongs to different inputs');
          }
          let item = previous ?? {
            step,
            job,
            input,
          };
          item.state = state;
          item.at = Date.now();
          if (!previous) observations.push(item);
          validatePortrait(current);
          return current;
        });
        return workspace.portrait.observations.find(item => item.job === job);
      },
    },
    'portrait.record': {
      stages,
      description: 'Record an observed job state or local outputs for the input returned by portrait.status.',
      run: ({
        folder,
        ...args
      }) => {
        let {
          workspace,
        } = change(folder, current => {
          let report = inspectPortrait(folder, current, verifyFile);
          let row = report.steps?.find(item => item.slot === args.step);
          let result = receipt(folder, row, args);
          current.portrait.results[args.step] = result;
          validatePortrait(current);
          return current;
        });
        return workspace.portrait.results[args.step];
      },
    },
    'portrait.rehearse': {
      stages,
      description: 'Get expression levels or inspect a local JSON trace of sampled motion, gaps and jumps.',
      run: ({
        folder,
        path,
      }) => ({
        targets: portraitTargets(),
        ...(path ? rehearse(folder, path) : {}),
      }),
    },
  };
}
