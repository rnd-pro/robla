#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';

import { alignClipWithOpenRouter, buildAlignedSequence, DEFAULT_OPENROUTER_ASR_MODEL } from '../src/align.js';
import { listCatalogShowFiles, readShowCatalog } from '../src/catalog.js';
import { checkShowMdScene } from '../src/check.js';
import { analyzeTourRhythm, formatRhythmReport } from '../src/rhythm.js';

function flagValue(args, name, fallback = '') {
  let index = args.indexOf(name);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback;
}

function printHelp() {
  process.stdout.write([
    'Usage: robla <command> [options]',
    '',
    'Commands:',
    '  inspect <catalogDir>                  List scenes and skipped folders in a ShowMD catalog',
    '  check <catalogDir>                    Validate ShowMD v1 syntax, audio manifests, and alignment windows',
    '  rhythm <catalogDir> [--locale ru] [--json]  Print static tour rhythm report',
    '  align <audioFile> --out <file> [--lang ru] [--speaker voice] [--model id]',
    '                                        Transcribe an audio clip via OpenRouter and write aligned JSON',
    '',
  ].join('\n'));
}

async function main() {
  let [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  if (command === 'inspect') {
    let dir = resolve(args[0] || '.');
    let catalog = readShowCatalog(dir);
    process.stdout.write(JSON.stringify({
      scenes: catalog.scenes.map((s) => ({
        locale: s.locale,
        order: s.order,
        id: s.id,
        mainFile: s.mainFile,
        detailsFile: s.detailsFile,
        words: s.scene.words.length,
        cues: s.scene.anchors.length,
      })),
      skipped: catalog.skipped,
      errors: catalog.errors,
    }, null, 2) + '\n');
    if (catalog.errors.length) process.exitCode = 1;
    return;
  }

  if (command === 'check') {
    let dir = resolve(args[0] || '.');
    let files = listCatalogShowFiles(dir);
    let totalErrors = 0;
    let totalCues = 0;
    for (let file of files) {
      let result = checkShowMdScene(readFileSync(file, 'utf8'), { file });
      totalCues += result.cues;
      for (let error of result.errors) {
        totalErrors += 1;
        process.stderr.write(`${error.file}:${error.line}: ${error.message}\n`);
      }
    }
    if (totalErrors > 0) {
      process.stderr.write(`robla check FAILED: ${totalErrors} errors across ${files.length} files\n`);
      process.exitCode = 1;
    } else {
      process.stdout.write(`robla check OK: ${files.length} files, ${totalCues} cues\n`);
    }
    return;
  }

  if (command === 'rhythm') {
    let dir = resolve(args[0] || '.');
    let locale = flagValue(args, '--locale', 'ru');
    let report = analyzeTourRhythm({ root: dir, locale });
    if (args.includes('--json')) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatRhythmReport(report));
    }
    return;
  }

  if (command === 'align') {
    let audioPath = resolve(args[0] || '');
    let outPath = resolve(flagValue(args, '--out', ''));
    if (!audioPath || !outPath) {
      process.stderr.write('robla align requires <audioFile> and --out <alignedJsonPath>\n');
      process.exitCode = 1;
      return;
    }
    let language = flagValue(args, '--lang', 'ru');
    let speaker = flagValue(args, '--speaker', 'default');
    let model = flagValue(args, '--model', DEFAULT_OPENROUTER_ASR_MODEL);
    let apiKey = process.env.OPENROUTER_API_KEY || '';
    let result = await alignClipWithOpenRouter({ audioPath, apiKey, language, model });
    let audioBytes = readFileSync(audioPath);
    let sequence = buildAlignedSequence({
      audioBytes,
      durationMs: result.durationMs,
      locale: language,
      speaker,
      transcript: result.text,
      words: result.words,
    });
    writeFileSync(outPath, `${JSON.stringify(sequence, null, 2)}\n`);
    process.stdout.write(`robla align OK: ${result.words.length} words, ${result.durationMs} ms -> ${outPath}\n`);
    return;
  }

  process.stderr.write(`Unknown command "${command}". Run "robla --help".\n`);
  process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
