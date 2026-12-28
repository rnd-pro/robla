// One command module for every way into production: the editor UI, the local endpoint and agent tools (WebMCP)
// call the same functions with the same arguments, so an agent and a person produce the same files. Each command
// names the stages it serves (none: every stage), so a stage lens can rank them; none is locked behind a stage.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AVATAR_EFFECTS } from '../avatar/effects.js';
import { validateAvatar } from '../avatar/format.js';
import { checkSeverities, diffCatalogItem, loadCatalog, searchCatalog } from './catalog.js';
import { assertWriter, writeAtomic } from './lock.js';
import { sha256Hex } from '../hash.js';
import { avatarFindings, checkOverrides, OVERRIDES_FILE } from './overrides.js';
import { inventoryCharacter } from './passport.js';
import { graphCommands } from './graph-commands.js';
import { inspectGraph } from './production-graph.js';
import { qualityCommands } from './quality-commands.js';
import { reviewCommands } from './review-commands.js';
import { sourceCommands } from './source-commands.js';
import { assertTour, judgeTourFindings, tourFindings, tourPath } from './tour-checks.js';
import * as ws from './workspace.js';

export const DEFAULT_CATALOG = fileURLToPath(new URL('../../catalog/', import.meta.url));
/** Where a character folder keeps its packed avatar and the overrides tuned on it. */
export const LIVE_AVATAR = 'out/avatar.json';
export const LIVE_OVERRIDES = `out/${OVERRIDES_FILE}`;

/**
 * @param {{ catalogFolder?: string }} [options]
 */
export function createProductionCommands({ catalogFolder = DEFAULT_CATALOG } = {}) {
  let catalog = loadCatalog(catalogFolder);
  let readWorkspace = (folder) => {
    let file = join(folder, ws.WORKSPACE_FILE);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  };
  let writeWorkspace = (folder, workspace) => {
    let checked = ws.validateWorkspace(workspace);
    if (!checked.valid) throw new Error(`workspace invalid: ${checked.errors.join('; ')}`);
    assertWriter(folder);
    writeAtomic(join(folder, ws.WORKSPACE_FILE), `${JSON.stringify(workspace, null, 2)}\n`);
    return workspace;
  };
  /** A check id of the catalog, with its `check/` prefix. */
  let catalogCheck = (check) => {
    let id = String(check).startsWith('check/') ? check : `check/${check}`;
    if (!catalog.get(id)) throw new Error(`no catalog check ${id}`);
    return id;
  };
  let change = (folder, update) => {
    let workspace = readWorkspace(folder);
    if (!workspace) throw new Error(`no ${ws.WORKSPACE_FILE} in ${folder}; run workspace.inventory first`);
    let result = update(workspace);
    let next = result.workspace ?? result;
    writeWorkspace(folder, next);
    return result.workspace ? result : { workspace: next };
  };
  /**
   * @param {any} avatar
   * @param {any} workspace
   * @param {Array<{ check: string, subject: string | null, message: string }>} [measured] findings of a valid
   *   avatar already checked
   */
  let checkResults = (avatar, workspace, measured) => {
    let format = validateAvatar(avatar);
    let findings = format.errors.map((message) => ({
      check: /effect/.test(message) ? 'effect.params' : 'format.valid',
      subject: null,
      message,
    }));
    if (format.valid) findings.push(...(measured ?? avatarFindings(avatar)));
    let lock = workspace?.catalog.lock ?? {};
    let severities = checkSeverities(catalog, lock);
    let results = ws.judgeFindings(workspace ?? ws.createWorkspace({ id: avatar.id ?? 'avatar', canvas: avatar.canvas }), findings, severities);
    return {
      results,
      warnings: format.warnings,
      blocking: results.filter((result) => result.blocking).length,
    };
  };

  /** @type {Record<string, { stages: string[], description: string, run: (args: any) => any }>} */
  let commands = {
    ...graphCommands({
      liveAvatar: LIVE_AVATAR,
      readWorkspace,
      change,
    }),
    ...reviewCommands({
      readWorkspace,
      change,
      checkResults,
      suggestions: (workspace) => suggest(workspace, checkSeverities(catalog, workspace.catalog.lock)),
      liveAvatar: LIVE_AVATAR,
    }),
    ...sourceCommands({
      liveOverrides: LIVE_OVERRIDES,
    }),
    ...qualityCommands({
      readWorkspace,
      severitiesOf: (workspace) => checkSeverities(catalog, workspace.catalog.lock),
      checkResults,
      packed: (folder) => (existsSync(join(folder, LIVE_AVATAR)) ? JSON.parse(readFileSync(join(folder, LIVE_AVATAR), 'utf8')) : null),
    }),
    'catalog.search': {
      stages: [],
      description: 'Find catalog items by stage, kind, traits or words.',
      run: (query = {}) => searchCatalog(catalog, query).map(({ id, itemVersion, kind, status, title, summary, stages }) => ({
        id,
        itemVersion,
        kind,
        status,
        title,
        summary,
        stages,
      })),
    },
    'catalog.get': {
      stages: [],
      description: 'One catalog item, its newest version unless a version is given.',
      run: ({ id, version }) => catalog.get(id, version),
    },
    'catalog.diff': {
      stages: [],
      description: 'What changes between two versions of a catalog item.',
      run: ({ id, from, to }) => diffCatalogItem(catalog, id, from, to),
    },
    'effect.list': {
      stages: [
        'S4',
      ],
      description: 'The effect kinds the engine draws.',
      run: () => Object.values(AVATAR_EFFECTS).map(({ kind, description }) => ({
        kind,
        description,
      })),
    },
    'effect.describe': {
      stages: [
        'S4',
      ],
      description: 'An effect kind with its parameters, bounds, defaults and tuning.',
      run: ({ kind }) => AVATAR_EFFECTS[kind] ?? null,
    },
    'overrides.check': {
      stages: [
        'S4',
      ],
      description: 'Check overrides (or out/overrides.json) against the packed out/avatar.json: its hash, the bounds, and the findings of the merged avatar with the project\'s severities. Writes nothing.',
      run: ({ folder, overrides }) => {
        let checked = checkOverrides({
          avatarFile: join(folder, LIVE_AVATAR),
          overrides,
        });
        let judged = checked.avatar ? checkResults(checked.avatar, readWorkspace(folder), checked.findings) : null;
        return {
          sha256: checked.sha256,
          valid: checked.valid,
          errors: checked.errors,
          results: judged?.results ?? [],
          blocking: judged?.blocking ?? 0,
          added: checked.added,
        };
      },
    },
    'overrides.save': {
      stages: [
        'S4',
      ],
      description: 'Save overrides to out/overrides.json after the same checks as overrides.check; refused overrides write nothing.',
      run: ({ folder, overrides }) => {
        let checked = checkOverrides({
          avatarFile: join(folder, LIVE_AVATAR),
          overrides,
        });
        if (!checked.valid) throw new Error(`overrides refused: ${checked.errors.join('; ')}`);
        assertWriter(folder);
        let text = `${JSON.stringify(overrides, null, 2)}\n`;
        writeAtomic(join(folder, LIVE_OVERRIDES), text);
        return {
          file: LIVE_OVERRIDES,
          sha256: checked.sha256,
          revision: sha256Hex(text),
          added: checked.added,
        };
      },
    },
    'workspace.inventory': {
      stages: [
        'S1',
        'S2',
        'S3',
      ],
      description: 'Build or refresh the workspace of a character folder: passports for every master, candidate and layer.',
      run: ({ folder, id, preset, sheets = [], parents = {}, at }) => {
        let previous = readWorkspace(folder);
        let presetId = preset && !preset.startsWith('preset/') && !catalog.get(preset) ? `preset/${preset}` : preset;
        let lock = presetId && !previous ? ws.lockFromPreset(catalog, presetId) : {};
        parents = {
          ...parents,
          ...Object.fromEntries(sheets.map((slot) => [slot, null])),
        };
        let { workspace, findings } = inventoryCharacter(folder, {
          id: id ?? previous?.id ?? folder.split(/[\\/]/).filter(Boolean).at(-1),
          previous,
          lock,
          parents,
          at,
        });
        writeWorkspace(folder, workspace);
        let severities = checkSeverities(catalog, workspace.catalog.lock);
        return {
          slots: Object.keys(workspace.slots).length,
          variants: Object.values(workspace.slots).reduce((sum, slot) => sum + Object.keys(slot.variants).length, 0),
          results: ws.judgeFindings(workspace, findings, severities),
          stale: ws.staleVariants(workspace),
        };
      },
    },
    'workspace.get': {
      stages: [],
      description: 'Read the workspace of a character folder.',
      run: ({ folder }) => readWorkspace(folder),
    },
    'variant.select': {
      stages: [
        'S1',
        'S3',
      ],
      description: 'Pick the variant a slot draws with.',
      run: ({ folder, slot, variant }) => change(folder, (workspace) => ws.selectVariant(workspace, slot, variant)).workspace.slots[slot],
    },
    'variant.judge': {
      stages: [
        'S1',
        'S2',
        'S3',
      ],
      description: 'Accept or reject a variant, with a note on what was looked at. An agent\'s judgement is recorded as the agent\'s, and a person can overrule it.',
      run: ({ folder, slot, variant, status, note, by, role }) => change(folder, (workspace) => ws.judgeVariant(workspace, slot, variant, status, note, by ? {
        by,
        role,
      } : null)).workspace.slots[slot].variants[variant],
    },
    'snapshot.take': {
      stages: [],
      description: 'Record the current selection of every slot.',
      run: ({ folder, label, by, pinned }) => change(folder, (workspace) => ws.takeSnapshot(workspace, { label, by, pinned })).id,
    },
    'snapshot.pin': {
      stages: [],
      description: 'Pin a snapshot (a selection to keep) or unpin it.',
      run: ({ folder, id, pinned }) => change(folder, (workspace) => ws.pinSnapshot(workspace, id, pinned)).workspace.snapshots.find((entry) => entry.id === id),
    },
    'snapshot.restore': {
      stages: [],
      description: 'Select every variant a snapshot names.',
      run: ({ folder, id }) => {
        change(folder, (workspace) => ws.restoreSnapshot(workspace, id));
        return id;
      },
    },
    'snapshot.compare': {
      stages: [],
      description: 'The slots two snapshots select differently.',
      run: ({ folder, a, b }) => ws.compareSnapshots(readWorkspace(folder), a, b),
    },
    'stage.set': {
      stages: [],
      description: 'Set the status of a stage.',
      run: ({ folder, stage, status, note }) => change(folder, (workspace) => ws.setStage(workspace, stage, status, note)).workspace.stages[stage],
    },
    'stage.suggest': {
      stages: [],
      description: 'Ranked next actions: stale artifacts first, then blocking findings, then stages in progress. Suggestions only.',
      run: ({ folder }) => {
        let workspace = readWorkspace(folder);
        return suggest(workspace, checkSeverities(catalog, workspace?.catalog.lock ?? {}));
      },
    },
    'check.run': {
      stages: [
        'S4',
        'S5',
      ],
      description: 'Validate and check a packed avatar, with the project\'s severities and waivers.',
      run: ({ avatarFile, folder }) => checkResults(JSON.parse(readFileSync(avatarFile, 'utf8')), folder ? readWorkspace(folder) : null),
    },
    'tour.link': {
      stages: [
        'S8',
      ],
      description: 'Link a tour that uses this character (its ShowMD scenes folder, absolute or relative to the character folder, and a locale) for the tour checks.',
      run: ({ folder, scenes, locale = '' }) => {
        let { root, recorded } = tourPath(folder, scenes);
        assertTour(root, locale);
        return change(folder, (workspace) => ws.linkTour(workspace, {
          scenes: recorded,
          locale,
        })).workspace.tours;
      },
    },
    'tour.unlink': {
      stages: [
        'S8',
      ],
      description: 'Remove a linked tour; its scenes folder as robla_workspace_get lists it under tours.',
      run: ({ folder, scenes }) => change(folder, (workspace) => ws.unlinkTour(workspace, scenes)).workspace.tours,
    },
    'tour.check': {
      stages: [
        'S8',
      ],
      description: 'Run the tour checks on every linked tour (or one): the ShowMD check (syntax, audio, alignment, gesture budget and overlaps) and the static rhythm analysis, judged with the project\'s severities and waivers. Writes nothing.',
      run: ({ folder, scenes }) => {
        let workspace = readWorkspace(folder);
        if (!workspace) throw new Error(`no ${ws.WORKSPACE_FILE} in ${folder}; run workspace.inventory first`);
        let linked = (workspace.tours ?? []).filter((tour) => !scenes || tour.scenes === scenes);
        if (scenes && !linked.length) throw new Error(`no linked tour ${scenes}`);
        let severities = checkSeverities(catalog, workspace.catalog.lock);
        let tours = linked.map((tour) => {
          let { findings, ...about } = tourFindings(tourPath(folder, tour.scenes).root, tour.locale);
          let placed = findings.map((finding) => ({
            ...finding,
            subject: finding.subject && `${tour.scenes}/${finding.subject}`,
          }));
          let results = judgeTourFindings(workspace, placed, severities);
          return {
            scenes: tour.scenes,
            ...about,
            results,
            blocking: results.filter((result) => result.blocking).length,
          };
        });
        return {
          tours,
          blocking: tours.reduce((sum, tour) => sum + tour.blocking, 0),
        };
      },
    },
    'decision.waive': {
      stages: [],
      description: 'Record a waiver of a check with a reason. A waiver an agent records stays proposed until a person grants it.',
      run: ({ folder, check, ...waiver }) => change(folder, (workspace) => ws.recordWaiver(workspace, {
        ...waiver,
        check: catalogCheck(check),
      })).id,
    },
    'decision.grant': {
      stages: [],
      description: 'Grant a proposed waiver (people only, never its proposer).',
      run: ({ folder, id, by, role }) => {
        change(folder, (workspace) => ws.decideWaiver(workspace, id, 'granted', { by, role }));
        return id;
      },
    },
    'decision.decline': {
      stages: [],
      description: 'Decline a proposed waiver with a note (people only, never its proposer); the finding stays open.',
      run: ({ folder, id, note, by, role }) => {
        change(folder, (workspace) => ws.decideWaiver(workspace, id, 'declined', { by, role, note }));
        return id;
      },
    },
    'lesson.propose': {
      stages: [],
      description: 'File a lesson from production and queue it as a catalog proposal; the catalog itself is not changed.',
      run: ({ folder, observation, evidence, proposal, by }) => {
        let { id, workspace } = change(folder, (current) => ws.recordLesson(current, { observation, evidence, proposal, by }));
        let queue = join(catalogFolder, 'proposals');
        mkdirSync(queue, { recursive: true });
        let file = join(queue, `${workspace.id}-${id}.json`);
        writeFileSync(file, `${JSON.stringify({ workspace: workspace.id, ...workspace.lessons.find((lesson) => lesson.id === id) }, null, 2)}\n`);
        return {
          id,
          file: `proposals/${workspace.id}-${id}.json`,
        };
      },
    },
    'project.upgradeItem': {
      stages: [],
      description: 'Move a pinned catalog item to another version; returns the diff, and writes only with confirm: true.',
      run: ({ folder, id, version, by, confirm = false }) => {
        let workspace = readWorkspace(folder);
        let result = ws.upgradeItem(workspace, catalog, id, version, { by });
        if (confirm) writeWorkspace(folder, result.workspace);
        return {
          diff: result.diff,
          written: confirm,
        };
      },
    },
  };
  return {
    catalog,
    commands,
    run: (name, args) => {
      let command = commands[name];
      if (!command) throw new Error(`unknown production command ${name}`);
      return command.run(args);
    },
  };
}

const SEVERITY_WEIGHT = {
  hard: 4,
  gate: 2,
  advisory: 0.5,
};

/**
 * Next actions for a workspace, most urgent first; each has a reason. Never a lock: any action may be done.
 *
 * @param {any} workspace
 * @param {Map<string, { severity: string }>} [severities] from `checkSeverities`
 */
export function suggest(workspace, severities = new Map()) {
  if (!workspace) return [];
  let actions = ws.staleVariants(workspace).map((entry) => ({
    action: workspace.graph?.[entry.slot] ? 'production.prepare' : 'variant.judge',
    target: `${entry.slot}/${entry.variant}`,
    reason: `stale: ${entry.reason}`,
    weight: 3,
  }));
  for (let branch of inspectGraph(workspace)) {
    if (branch.open.length) actions.push({
      action: 'production.plan',
      target: branch.slot,
      reason: branch.open.join(', '),
      weight: 3,
    });
  }
  let now = new Date().toISOString();
  // A waiver a person granted, or one an agent proposed and a person has yet to decide, needs no further action.
  let waived = (check, subject) => workspace.decisions.some((decision) => decision.type === 'waiver' && decision.state !== 'declined'
    && decision.check === check && (decision.scope === 'avatar' || decision.scope === subject)
    && (!decision.expires || decision.expires > now));
  for (let [slotId, slot] of Object.entries(workspace.slots)) {
    let selected = slot.variants[slot.selected];
    let target = `${slotId}/${slot.selected}`;
    // A slot whose files are gone and whose variant was rejected is a part taken out of the plan.
    if (slot.missing && selected?.status === 'rejected') continue;
    if (selected?.status === 'rejected') {
      actions.push({
        action: 'variant.select',
        target: slotId,
        reason: `the selected variant ${slot.selected} is rejected: select another one or make a new one`,
        weight: SEVERITY_WEIGHT.gate,
      });
      continue;
    }
    for (let finding of selected?.findings ?? []) {
      let check = `check/${finding.check}`;
      let severity = severities.get(check)?.severity ?? 'gate';
      let judged = selected.status === 'accepted';
      if (waived(check, finding.subject) || (judged && severity === 'advisory')) continue;
      // Judging again does not clear a finding of an accepted variant: it is waived with a reason or the variant replaced.
      actions.push({
        action: judged && severity !== 'hard' ? 'decision.waive' : 'variant.judge',
        target: judged && severity !== 'hard' ? check : target,
        reason: judged ? `${severity}: ${finding.message} (${target} is accepted: waive the finding with a reason, or replace the variant)` : `${severity}: ${finding.message}`,
        weight: SEVERITY_WEIGHT[severity],
      });
    }
    if (selected?.status === 'candidate') {
      actions.push({
        action: 'variant.judge',
        target: `${slotId}/${slot.selected}`,
        reason: 'selected but not judged yet',
        weight: 1,
      });
    }
  }
  for (let [stage, entry] of Object.entries(workspace.stages)) {
    if (['IN_PROGRESS', 'FAILED', 'AWAITING_OWNER'].includes(entry.status)) {
      actions.push({
        action: 'stage.set',
        target: stage,
        reason: `stage is ${entry.status}`,
        weight: 1,
      });
    }
  }
  return actions.sort((a, b) => b.weight - a.weight);
}
