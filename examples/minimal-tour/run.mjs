import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeTourRhythm,
  checkShowCatalog,
  compileShowCatalog,
  formatRhythmReport,
} from '../../src/index.js';

let exampleDir = dirname(fileURLToPath(import.meta.url));
let scenesRoot = join(exampleDir, 'scenes');

// 1. Validate catalog layout, ShowMD v1 syntax, audio manifest hashes, and timing windows.
let checked = checkShowCatalog(scenesRoot);
if (checked.errors.length) {
  let details = checked.errors.map((err) => `${err.file}:${err.line}: ${err.message}`).join('\n');
  throw new Error(`ShowMD check failed:\n${details}`);
}
process.stdout.write(`check OK: ${checked.files} files, ${checked.cues} cues\n`);

// 2. Analyze static tour rhythm before opening a browser.
let rhythm = analyzeTourRhythm({ root: scenesRoot, locale: 'en' });
process.stdout.write(formatRhythmReport(rhythm));

// 3. Compile scenes into a workspace-presentation-authoring-project-v2 payload.
let compiled = compileShowCatalog({
  root: scenesRoot,
  locale: 'en',
  show: {
    id: 'minimal-tour',
    prefix: 'minimal-tour',
    metadataKey: 'minimalTour',
    title: 'Minimal Guided Tour',
  },
});
if (compiled.errors.length) {
  let details = compiled.errors.map((err) => `${err.file}:${err.line}: ${err.message}`).join('\n');
  throw new Error(`ShowMD compile failed:\n${details}`);
}

let { project } = compiled;
let entryCount = Object.keys(project.script.metadata.minimalTour.entries).length;
process.stdout.write(
  `compile OK: ${entryCount} entries, ${project.cells.length} cells, ${project.assets.length} audio assets\n`,
);
