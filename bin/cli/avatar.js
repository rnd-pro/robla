import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';

import { checkAvatar } from '../../src/avatar/check.js';
import { packAvatar, readSkin } from '../../src/avatar/pack.js';
import { decodePng, encodePng } from '../../src/avatar/png.js';
import { analyzeMusic, readWav } from '../../src/music.js';
import { createProductionCommands } from '../../src/production/commands.js';
import { checkOverrides } from '../../src/production/overrides.js';

function formatAvatarReport({ inputs, depths, moods, gestures, features, mouth, motion, problems }) {
  let share = (motion) => `${(motion * 100).toFixed(1)}%`;
  return [
    'inputs (farthest motion as a share of the canvas height, + layers that swap or fade):',
    ...inputs.map((input) => `  ${input.id.padEnd(12)} ${input.status.padEnd(8)} ${share(input.motion)} +${input.swapped}`),
    ...depths.map((turn) => `depths of ${turn.id}: ${turn.depths} across ${turn.layers} moving layers`),
    `state faces against idle: ${moods.map((mood) => `${mood.state} ${share(mood.motion)} +${mood.swapped}`).join(', ')}`,
    ...(gestures.length ? [`own gestures against rest: ${gestures.map((gesture) => `${gesture.name} ${share(gesture.motion)} +${gesture.swapped}`).join(', ')}`] : []),
    `mouth positions ${features.mouthShapes}, physics chains ${features.physics}, inner parallax layers ${features.parallax}, `
      + `clipped layers ${features.clipped}`,
    `mouth mechanics ${mouth.mechanics}${mouth.declared ? '' : ' (not declared)'}${mouth.criteria.length ? `: ${mouth.criteria.map((criterion) => `${criterion.id} ${criterion.status}`).join(', ')}` : ''}`,
    ...mouth.criteria.filter((criterion) => criterion.status === 'review').map((criterion) => `  review ${criterion.id}: ${criterion.reason}`),
    ...(motion.order.parts.length ? [`a turn, half way (ms) and overshoot: head ${motion.order.headHalfMs}, `
      + `${motion.order.parts.filter((part) => part.halfMs !== null).map((part) => `${part.id} ${part.halfMs} ${Math.round(100 * part.overshoot)}%`).join(', ')}`] : []),
    ...(motion.limits ? [`holes at the limits of motion (square units): ${motion.limits.map((pose) => `${pose.name} ${pose.holes}`).join(', ')}`] : []),
    problems.length ? `robla avatar-check: ${problems.length} problem(s)` : 'robla avatar-check OK',
    ...problems.map((problem) => `  - ${problem}`),
    '',
  ].join('\n');
}

export const AVATAR_COMMANDS = {
  'avatar-pack'(positionals, flags) {
    let [rigPath, skinDir] = positionals;
    let outDir = flags['--out'] || '';
    if (!rigPath || !skinDir || !outDir) {
      process.stderr.write('robla avatar-pack requires <rig.json>, <skinDir> and --out <dir>\n');
      process.exitCode = 1;
      return;
    }
    let scale = Number(flags['--scale'] || 1);
    let rig = JSON.parse(readFileSync(resolve(rigPath), 'utf8'));
    let { avatar, atlas } = packAvatar({ rig, skin: readSkin(rig, resolve(skinDir)), scale });
    mkdirSync(resolve(outDir), { recursive: true });
    writeFileSync(join(resolve(outDir), 'avatar.json'), `${JSON.stringify(avatar)}\n`);
    writeFileSync(join(resolve(outDir), avatar.atlas.file), encodePng(atlas));
    let vertices = avatar.layers.reduce((sum, layer) => sum + layer.mesh.vertices.length, 0);
    process.stdout.write(`robla avatar-pack OK: ${avatar.layers.length} layers, ${vertices} vertices, atlas ${atlas.width}x${atlas.height} -> ${outDir}\n`);
    return;
  },

  beats(positionals, flags) {
    let [trackFile] = positionals;
    if (!trackFile || !flags['--out']) {
      process.stderr.write('robla beats requires <track.wav> and --out <file>\n');
      process.exitCode = 1;
      return;
    }
    let { samples, sampleRate } = readWav(readFileSync(resolve(trackFile)));
    let music = analyzeMusic(samples, sampleRate);
    writeFileSync(resolve(flags['--out']), `${JSON.stringify(music)}\n`);
    process.stdout.write(`robla beats OK: ${music.bpm} bpm, ${music.beats.length} beats, confidence ${music.confidence} -> ${flags['--out']}\n`);
  },

  'avatar-check'(positionals, flags) {
    let [avatarPath] = positionals;
    if (!avatarPath) {
      process.stderr.write('robla avatar-check requires <avatar.json>\n');
      process.exitCode = 1;
      return;
    }
    let atlas = flags['--atlas'] ? decodePng(readFileSync(resolve(flags['--atlas']))) : undefined;
    let report = checkAvatar(JSON.parse(readFileSync(resolve(avatarPath), 'utf8')), { atlas });
    process.stdout.write(flags['--json'] ? `${JSON.stringify(report, null, 2)}\n` : formatAvatarReport(report));
    if (report.problems.length) process.exitCode = 1;
    return;
  },

  'avatar-overrides'(positionals, flags) {
    let [avatarPath, overridesPath] = positionals;
    if (!avatarPath) {
      process.stderr.write('robla avatar-overrides requires <avatar.json>\n');
      process.exitCode = 1;
      return;
    }
    let overrides = overridesPath ? JSON.parse(readFileSync(resolve(overridesPath), 'utf8')) : undefined;
    let { avatar, ...report } = checkOverrides({ avatarFile: resolve(avatarPath), overrides });
    if (avatar && flags['--out']) writeFileSync(resolve(flags['--out']), `${JSON.stringify(avatar)}\n`);
    if (!report.valid) process.exitCode = 1;
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify({ ...report, overrides: undefined }, null, 2)}\n`);
      return;
    }
    let lines = report.valid
      ? [
        `robla avatar-overrides OK${report.overrides ? '' : ' (no overrides)'}: ${report.findings.length} finding(s), ${report.added.length} added by the overrides`,
        ...report.added.map((finding) => `  + ${finding.message}`),
      ]
      : ['robla avatar-overrides refused:', ...report.errors.map((error) => `  - ${error}`)];
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  },

  'avatar-workspace'(positionals, flags) {
    let [folder] = positionals;
    if (!folder) {
      process.stderr.write('robla avatar-workspace requires <characterDir>\n');
      process.exitCode = 1;
      return;
    }
    let production = createProductionCommands();
    let sheets = (flags['--sheets'] ?? '').split(',').filter(Boolean);
    let parents = Object.fromEntries(sheets.map((slot) => [slot, null]));
    let summary = production.run('workspace.inventory', { folder: resolve(folder), id: flags['--id'], preset: flags['--preset'], parents, at: flags['--at'] });
    let actions = production.run('stage.suggest', { folder: resolve(folder) });
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify({ ...summary, actions }, null, 2)}\n`);
      return;
    }
    let lines = [
      `robla avatar-workspace: ${summary.slots} slot(s), ${summary.variants} variant(s), ${summary.stale.length} stale`,
      ...summary.stale.map((entry) => `  stale ${entry.slot}/${entry.variant}: ${entry.reason}`),
      ...summary.results.filter((result) => result.severity !== 'advisory').map((result) => `  ${result.severity}${result.waivedBy ? ` (waived ${result.waivedBy})` : ''}: ${result.message}`),
      `  advisory: ${summary.results.filter((result) => result.severity === 'advisory').length} finding(s), see --json`,
      'next:',
      ...actions.slice(0, 8).map((action) => `  ${action.action} ${action.target}: ${action.reason}`),
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  },

  async 'avatar-editor'(positionals, flags) {
    let scenes = (flags['--scene'] ?? []).map((folder) => resolve(folder));
    // Avatars are optional: a scene folder alone is enough to start.
    if (!positionals.length && !scenes.length) {
      process.stderr.write('robla avatar-editor requires <characterDir>... or --scene <sceneDir>\n');
      process.exitCode = 1;
      return;
    }
    // A scene folder the person names is theirs to start in, so it is made when missing.
    for (let folder of scenes) mkdirSync(folder, { recursive: true });
    let folders = positionals.map((folder) => resolve(folder));
    // Refused before anything listens: a folder that is missing or is a file has no workspace to serve or lock.
    let unusable = folders.find((folder) => !statSync(folder, { throwIfNoEntry: false })?.isDirectory());
    if (unusable) {
      process.stderr.write(`robla avatar-editor: ${unusable} ${existsSync(unusable) ? 'is not a folder' : 'does not exist'}; give a character folder\n`);
      process.exitCode = 1;
      return;
    }
    let { EDITOR_PORT, editorFor } = await import('../../src/production/editor-discovery.js');
    let report = (entry) => process.stdout.write(flags['--json']
      ? `${JSON.stringify(entry)}\n`
      : [
        `robla avatar-editor: ${entry.url}${entry.existing ? ` (already running, pid ${entry.pid})` : ` (${entry.states}; Ctrl+C to stop)`}`,
        'MCP for agents: claude mcp add robla-editor -- robla avatar-editor-mcp',
        `  or over HTTP: ${entry.mcpUrl} with the bearer token from robla avatar-editor-token`,
        '',
      ].join('\n'));
    // One editor per folder: a second launch points at the one already running.
    let running = editorFor([
      ...folders,
      ...scenes,
    ]);
    if (running) {
      report({
        ...running,
        existing: true,
      });
      return;
    }
    let [{ startEditorServer }, { editorToken }, { watchParentProcess }] = await Promise.all([
      import('../../src/production/editor-server.js'),
      import('../../src/production/editor-token.js'),
      import('symbiote-ui/desktop/node'),
    ]);
    let { server, url, mcpUrl } = await startEditorServer(folders, {
      scenes,
      port: Number(flags['--port'] ?? process.env.ROBLA_EDITOR_PORT ?? EDITOR_PORT),
      token: flags['--token'] || editorToken(),
      teamMemory: flags['--team-memory'] ?? process.env.ROBLA_TEAM_MEMORY,
      teamMemoryEntry: flags['--team-memory-entry'] ?? process.env.ROBLA_TEAM_MEMORY_ENTRY,
      announce: true,
    });
    let { workspaces } = await (await fetch(`${url}editor.json`)).json();
    let states = await Promise.all(workspaces.map(async ({ name, base }) => {
      let { writable, holder, refusal } = await (await fetch(new URL(`${base}editor.json`, url))).json();
      if (writable) return `${name}: writes to the folder`;
      return `${name}: read-only, ${holder ? `held by ${holder.owner} pid ${holder.pid}` : refusal}`;
    }));
    report({
      url,
      mcpUrl,
      pid: process.pid,
      folders: [
        ...folders,
        ...scenes,
      ],
      existing: false,
      states: states.join('; '),
    });
    // Closing the server gives up the folders' writer locks and removes its discovery file.
    let stop = () => server.close(() => process.exit(0));
    for (let signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
    // The desktop app gives its pid (SYMBIOTE_DESKTOP_PARENT_PID), so the editor stops when the app is gone.
    watchParentProcess({
      onGone: stop,
    });
    return;
  },

  async 'avatar-editor-mcp'(positionals) {
    let { runEditorBridge } = await import('../../src/production/editor-bridge.js');
    runEditorBridge({
      folders: positionals.map((folder) => resolve(folder)),
    });
  },

  async 'avatar-editor-token'() {
    let { editorToken } = await import('../../src/production/editor-token.js');
    process.stdout.write(`${editorToken()}\n`);
  },

  async 'avatar-editors'(positionals, flags) {
    let { runningEditors } = await import('../../src/production/editor-discovery.js');
    let editors = runningEditors();
    process.stdout.write(flags['--json']
      ? `${JSON.stringify(editors, null, 2)}\n`
      : `${editors.map((entry) => `${entry.url} pid ${entry.pid}: ${entry.folders.join(', ')}`).join('\n') || 'robla avatar-editors: none running'}\n`);
  },

  'avatar-catalog'(positionals, flags) {
    let production = createProductionCommands();
    let items = production.run('catalog.search', { text: positionals.join(' '), stage: flags['--stage'], kind: flags['--kind'] });
    if (flags['--json']) {
      process.stdout.write(`${JSON.stringify(items, null, 2)}\n`);
      return;
    }
    let lines = items.map((item) => `${item.id}@${item.itemVersion} [${item.status}] ${item.title}: ${item.summary}`);
    process.stdout.write(`${lines.join('\n') || 'robla avatar-catalog: nothing found'}\n`);
    return;
  },
};
