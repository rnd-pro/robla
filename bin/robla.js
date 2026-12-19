#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { AVATAR_COMMANDS } from './cli/avatar.js';
import { TOUR_COMMANDS } from './cli/tour.js';

const PACKAGE_JSON_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
const VALUE_FLAGS = new Set([
  '--at',
  '--port',
  '--token',
  '--team-memory',
  '--team-memory-entry',
  '--sheets',
  '--preset',
  '--stage',
  '--kind',
  '--page',
  '--viewport',
  '--chrome',
  '--locale',
  '--out',
  '--lang',
  '--speaker',
  '--model',
  '--id',
  '--title',
  '--prefix',
  '--speech-wait',
  '--mode',
  '--format',
  '--voice',
  '--catalog',
  '--scale',
  '--atlas',
  '--scene',
]);
/** Value options that may be given more than once; they collect their values in a list. */
const LIST_FLAGS = new Set([
  '--scene',
]);
const BOOL_FLAGS = new Set([
  '--json',
  '--strict',
  '--force',
  '--require-audio',
  '--help',
  '-h',
  '--version',
  '-v',
]);
const COMMANDS = {
  ...TOUR_COMMANDS,
  ...AVATAR_COMMANDS,
};

function readPackageVersion() {
  try {
    let pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function parseCliArgs(rawArgs) {
  let positionals = [];
  let flags = {};
  for (let i = 0; i < rawArgs.length; i += 1) {
    let token = rawArgs[i];
    if (token === '--') {
      positionals.push(...rawArgs.slice(i + 1));
      break;
    }
    if (BOOL_FLAGS.has(token)) {
      flags[token] = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      let next = rawArgs[i + 1];
      if (next === undefined || next.startsWith('-')) {
        throw new Error(`Option ${token} requires a value.`);
      }
      flags[token] = LIST_FLAGS.has(token) ? [...(flags[token] ?? []), next] : next;
      i += 1;
      continue;
    }
    if (token.startsWith('--') && token.includes('=')) {
      let eq = token.indexOf('=');
      let name = token.slice(0, eq);
      let value = token.slice(eq + 1);
      if (VALUE_FLAGS.has(name)) {
        flags[name] = LIST_FLAGS.has(name) ? [...(flags[name] ?? []), value] : value;
        continue;
      }
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown option "${token}". Run "robla --help".`);
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

function printHelp() {
  process.stdout.write([
    `robla v${readPackageVersion()} — standalone ShowMD v1 guided tour toolchain`,
    '',
    'Usage: robla <command> [options]',
    '',
    'Commands:',
    '  init [targetDir] [--mode text|tts|audio] [--locale en] [--id welcome] [--force]',
    '                                        Scaffold a starter ShowMD catalog (default mode: text)',
    '  inspect <catalogDir>                  List scenes, locales, and skipped folders in a catalog',
    '  check <catalogDir> [--locale <loc>] [--require-audio] [--json]',
    '                                        Validate ShowMD v1 syntax, targets, manifests, and timing windows',
    '  rhythm <catalogDir> [--locale <loc>] [--json] [--strict]',
    '         [--page <url>] [--viewport 1280x720] [--chrome <path>]',
    '                                        Print static tour rhythm report; --page also plays the tour of that',
    '                                        page in headless Chrome and reports scroll jumps and bounces',
    '                                        (--strict fails on [important])',
    '  compile <catalogDir> [--locale <loc>] [--out <file>] [--require-audio]',
    '          [--id <id>] [--title <title>] [--prefix <prefix>] [--speech-wait explicit|all]',
    '                                        Compile a ShowMD catalog to presentation project JSON',
    '  align <audioFile> --out <file> [--lang en] [--speaker default] [--model <id>]',
    '                                        Transcribe an audio clip via OpenRouter and write aligned JSON',
    '  manifest <releaseDir> --voice <id> --locale <loc> [--catalog <scenesDir>] [--out <file>]',
    '                                        Build a content-addressed manifest.json from clips/ and aligned/',
    '  export <alignedJsonOrShowMd> [--format vtt|srt] [--out <file>]',
    '                                        Export WebVTT or SRT subtitles from aligned JSON or a .show.md scene',
    '  avatar-pack <rig.json> <skinDir> --out <dir> [--scale 1]',
    '                                        Pack full-canvas layer PNGs (<layer>.png, <layer>@<frame>.png) onto a rig:',
    '                                        writes avatar.json and atlas.png with silhouette meshes',
    '  beats <track.wav> --out <file>        Write the tempo, the beats and their low, mid and high hits for avatars to',
    '                                        move to (16-bit PCM WAV)',
    '  avatar-check <avatar.json> [--atlas <atlas.png>] [--json]',
    '                                        Report engine inputs the avatar drops, flat head turns, states without a',
    '                                        face of their own and parts that lead a turn; with its full atlas as PNG,',
    '                                        also holes at the limits of its motion (exit 1 while any remain)',
    '  avatar-overrides <avatar.json> [overrides.json] [--out <merged.json>] [--json]',
    '                                        Check overrides (default: overrides.json next to the avatar) against the',
    '                                        avatar hash and the tuning bounds, report the findings they add, and write',
    '                                        the merged avatar with --out (exit 1 when refused)',
    '  avatar-workspace <characterDir> [--id <id>] [--preset <id>] [--sheets <slot,...>] [--at <iso>] [--json]',
    '                                        Build or refresh avatar.workspace.json: passports for the master, candidates',
    '                                        and layers, stale variants and suggested next actions; --sheets names',
    '                                        sprite-sheet slots, which are not registered or held to the canvas',
    '  avatar-editor [<characterDir>...] [--scene <dir>]... [--port <n>] [--token <t>] [--team-memory <dir>] [--team-memory-entry <url>] [--json]',
    '                                        Serve the production editor of character folders on 127.0.0.1 (port 47817',
    '                                        unless taken): one writer per folder, WebMCP tools in the page and an MCP',
    '                                        endpoint for agents; points at the editor already serving the folders',
    '                                        A folder with a scene.json opens in the Scene workspace; --scene opens a',
    '                                        scene folder that has none yet (made when missing), to start a blank scene;',
    '                                        character folders are optional when a scene folder is given',
    '                                        --team-memory: a local folder of Team Memory documents by their paths, for',
    '                                        the skill text the guide cites (ROBLA_TEAM_MEMORY; --team-memory-entry or',
    '                                        ROBLA_TEAM_MEMORY_ENTRY names the entry point agents read it from otherwise)',
    '  avatar-editor-mcp [characterDir...]   stdio MCP server for agents, forwarding to the running editor',
    '  avatar-editor-token                   Print the editor\'s MCP bearer token (macOS Keychain)',
    '  avatar-editors [--json]               List the running editors',
    '  avatar-catalog [words...] [--stage S1..S8] [--kind trait|preset|effect|check|recipe] [--json]',
    '                                        Search the production catalog of traits, presets, effects, checks and recipes',
    '',
    'Global options:',
    '  -h, --help                            Show this help message',
    '  -v, --version                         Show package version',
    '',
  ].join('\n'));
}

async function main() {
  let raw = process.argv.slice(2);
  let [command, ...rest] = raw;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    return;
  }
  if (command === '--version' || command === '-v') {
    process.stdout.write(`${readPackageVersion()}\n`);
    return;
  }

  let { positionals, flags } = parseCliArgs(rest);
  if (flags['--help'] || flags['-h']) {
    printHelp();
    return;
  }

  if (Object.hasOwn(COMMANDS, command)) {
    await COMMANDS[command](positionals, flags);
    return;
  }

  process.stderr.write(`Unknown command "${command}". Run "robla --help".\n`);
  process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
