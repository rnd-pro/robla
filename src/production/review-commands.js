// The commands that tell where a character stands against the base level and what is still open: the required
// mouths and emotions, the open issues, the issues people and agents record, and the phrases to check speech with.
// They join the production commands (commands.js) and reach agents through the same endpoint and tools.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BASE_EMOTIONS, BASE_VISEMES, baseLevel, MOUTH_MECHANICS } from '../avatar/base-level.js';
import { openIssues, resolvedIssues, standardReport } from './issues.js';
import { listPhrases } from './phrases.js';
import * as ws from './workspace.js';

/**
 * @param {{
 *   readWorkspace: (folder: string) => any,
 *   change: (folder: string, update: (workspace: any) => any) => any,
 *   checkResults: (avatar: any, workspace: any) => { results: any[] },
 *   suggestions: (workspace: any) => Array<{ action: string, target: string, reason: string }>,
 *   liveAvatar: string,
 * }} helpers from createProductionCommands
 */
export function reviewCommands({ readWorkspace, change, checkResults, suggestions, liveAvatar }) {
  let packed = (folder) => {
    let file = join(folder, liveAvatar);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  };
  return {
    'base.report': {
      stages: [
        'S4',
        'S5',
        'S7',
      ],
      description: `The character against the base standard, the one minimum every avatar meets, read from the packed ${liveAvatar} and the workspace: each required mouth (the speech states ${BASE_VISEMES.map((viseme) => viseme.id).join(', ')}, with the sounds each one covers), each base emotion (${BASE_EMOTIONS.join(', ')}), blink and breath present or missing; the declared mouth mechanics (${Object.keys(MOUTH_MECHANICS).join(', ')}) with each criterion met, missing or left to review; and the optional extensions (custom moods, gestures). met is true when every required avatar criterion is present; standard lists every criterion (avatar, workspace and review) with its status, and standard.met is true when none is missing.`,
      run: ({ folder }) => {
        let avatar = packed(folder);
        if (!avatar) throw new Error(`no packed ${liveAvatar} in ${folder}: pack the rig first`);
        let level = baseLevel(avatar);
        return {
          ...level,
          standard: standardReport(level, readWorkspace(folder)),
        };
      },
    },
    'issues.list': {
      stages: [],
      description: 'The open issues of the character: recorded issues, missing base-level mouths and emotions, blocking findings of the packed avatar, the workflow\'s next actions, waivers a person has to decide and the look at the assembled rig that the noise baseline asks for. Each has a kind, a subject, a message, the action that settles it and who settles it (agent, person or owner). With resolved: true, also the resolved recorded issues with their resolution.',
      run: ({ folder, resolved = false }) => {
        let workspace = readWorkspace(folder);
        if (!workspace) throw new Error(`no ${ws.WORKSPACE_FILE} in ${folder}; run workspace.inventory first`);
        let avatar = packed(folder);
        return {
          ...openIssues({
            workspace,
            avatar,
            avatarResults: avatar ? checkResults(avatar, workspace).results : [],
            actions: suggestions(workspace),
          }),
          ...(resolved ? { resolved: resolvedIssues(workspace) } : {}),
        };
      },
    },
    'issue.add': {
      stages: [],
      description: 'Record an open issue of the character that no check reports (a defect seen in the rig, a gap in the plan), with what it is about.',
      run: ({ folder, text, subject, by, role }) => change(folder, (workspace) => ws.recordIssue(workspace, {
        text,
        subject,
        by,
        role,
      })).id,
    },
    'issue.resolve': {
      stages: [],
      description: 'Resolve an open recorded issue with a note on what was done and how it was checked.',
      run: ({ folder, id, note, by, role }) => {
        change(folder, (workspace) => ws.resolveIssue(workspace, id, {
          note,
          by,
          role,
        }));
        return id;
      },
    },
    'phrases.list': {
      stages: [
        'S6',
      ],
      description: 'The phrases to check the character\'s speech with: its own recorded lines (voice/index.json), else the base phrases (the robot\'s recorded tour lines), each with its text, length, word times and the base visemes it makes the mouth take. Play one in the editor page with robla_ui_avatar_speak.',
      run: ({ folder }) => listPhrases(folder),
    },
  };
}
