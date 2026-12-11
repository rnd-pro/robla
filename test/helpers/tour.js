import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * @param {string} id
 * @param {string} body
 */
export const tourScene = (id, body) => [
  '---',
  `id: ${id}`,
  'lang: en-US',
  'showmd: v1',
  'narration: text',
  'speechWait: explicit',
  `title: ${id}`,
  'chat: A tour for the checks.',
  '---',
  '',
  `## [${id} | mode=read] ${id}`,
  '',
  body,
  '',
].join('\n');

/**
 * A text-narrated tour: a scene that presses one control twice, a scene whose last cue comes right before its end and
 * is followed by a slow start, and a last scene that ends right after its cue.
 */
export function makeTour() {
  let root = mkdtempSync(join(tmpdir(), 'robla-tour-'));
  let scenes = {
    '010-steps': tourScene('steps', '<!-- @go pages/app -->Three steps to take. First you write the whole script, and then <!-- @do nextStep click -->you record the voice of the guide, and after that <!-- @do nextStep click -->you press play and watch the whole tour run from its start to its end.'),
    '020-cta': tourScene('cta', '<!-- @show intro -->Everything you need is waiting on this page, and the button to start is <!-- @show cta -->here.'),
    '030-next': tourScene('next', 'Now we slowly move along to the following part of the page, <!-- @mark source -->where the source of every tour lives in plain files you can <!-- @show finale -->open.'),
  };
  for (let [folder, text] of Object.entries(scenes)) {
    mkdirSync(join(root, 'en', folder), { recursive: true });
    writeFileSync(join(root, 'en', folder, 'main.show.md'), text);
  }
  return root;
}
