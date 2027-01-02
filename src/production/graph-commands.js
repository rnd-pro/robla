import { readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { rehearseAvatar } from '../avatar/rehearsal.js';
import { sha256Hex } from '../hash.js';
import { inspectGraph, planPart, readyBranch, recordGeneration } from './production-graph.js';
import { portraitCommands } from './portrait-commands.js';

function checkedFile(root, passport) {
  let path = realpathSync(join(root, passport.file));
  if (!path.startsWith(root + sep)) throw new Error('Source is outside the project');
  if (sha256Hex(readFileSync(path)) !== passport.sha256) {
    throw new Error('Refresh inventory for ' + passport.file);
  }
  return passport.file;
}

/** Check the whole ancestry on disk before handing files to a generator or recording the response. */
export function generationBrief(folder, workspace, slot) {
  let branch = readyBranch(workspace, slot);
  let root = realpathSync(folder);
  let checked = new Map();
  let verify = ({ slot, variant }) => {
    let passport = workspace.slots[slot].variants[variant];
    if (!checked.has(passport)) {
      checked.set(passport, checkedFile(root, passport));
      for (let parent of passport.generation?.inputs ?? []) verify(parent);
    }
    return checked.get(passport);
  };
  return {
    ...branch,
    files: branch.inputs.map(verify),
  };
}

export function graphCommands({ readWorkspace, change, liveAvatar }) {
  let packed = (folder) => JSON.parse(readFileSync(join(folder, liveAvatar), 'utf8'));
  let rigStages = [
    'S4',
    'S5',
  ];
  let stages = [
    'S2',
    'S3',
  ];
  return {
    ...portraitCommands({
      readWorkspace,
      change,
      verifyFile: checkedFile,
    }),
    'rehearsal.run': {
      stages: rigStages,
      description: 'Inspect the packed rig at intermediate poses, limits, gestures and physics responses. Return the worst pose per metric.',
      run: ({ folder }) => rehearseAvatar(packed(folder), readWorkspace(folder)?.probes),
    },
    'rehearsal.configure': {
      stages: rigStages,
      description: 'Set seam, tip and shadow probes keyed by packed layer id. Vertices use zero-based indices.',
      run: ({ folder, probes }) => {
        rehearseAvatar(packed(folder), probes);
        return change(folder, (workspace) => ({
          ...workspace,
          probes,
        })).workspace.probes;
      },
    },
    'production.graph': {
      stages,
      description: 'Inspect branches, outstanding breakdown decisions and outdated variants.',
      run: ({ folder }) => inspectGraph(readWorkspace(folder)),
    },
    'production.plan': {
      stages,
      description: 'Plan a character, scenery, guide, shadow or map. Inputs are ordered {role,slot} entries. Save incomplete decisions to track open work.',
      run: ({ folder, ...input }) => {
        let { workspace } = change(folder, (current) => planPart(current, input));
        return workspace.graph[input.slot];
      },
    },
    'production.prepare': {
      stages,
      description: 'Verify dependencies and return exact files for a generation. Resume its conversation or start a new one if null.',
      run: ({ folder, slot }) => generationBrief(folder, readWorkspace(folder), slot),
    },
    'production.record': {
      stages,
      description: 'Attach a generator receipt to an inventoried variant. Report ordered {role,slot,variant,sha256} inputs actually sent.',
      run: ({ folder, ...input }) => {
        let { slot, variant } = input;
        let { workspace } = change(folder, (current) => {
          generationBrief(folder, current, slot);
          let next = recordGeneration(current, input);
          checkedFile(realpathSync(folder), next.slots[slot].variants[variant]);
          return next;
        });
        return workspace.slots[slot].variants[variant].generation;
      },
    },
  };
}
