// The skill text a catalog item cites, for the agents the editor guides. A reference names a document and an anchor
// in it: `robla:<path>` is a file of this package; `team-memory:<path>` is a Team Memory document by its path, read
// from a local folder that holds Team Memory documents under their paths when the person names one. Robla keeps no
// credentials for the team's document store: without a local copy the reference says where the agent reads it
// itself (its own Team Memory access, or the entry point the person named).

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROBLA_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ROBLA_PREFIX = 'robla:';
const TEAM_MEMORY_PREFIX = 'team-memory:';
const EXCERPT_LIMIT = 3000;
const LIST_ITEM = /^\s*(?:[-*]|\d+\.)\s/;
const LEAD_IN = /^\s*(?:RULE:|\*\*)/;

/**
 * @typedef {Object} KnowledgeOptions
 * @property {string} [teamMemory] a local folder holding Team Memory documents under their paths
 * @property {string} [teamMemoryEntry] the link of the Team Memory entry point, named in the reading instruction
 */

/**
 * @typedef {Object} Knowledge
 * @property {string} doc
 * @property {string} anchor
 * @property {'robla' | 'team-memory' | 'other'} source
 * @property {string | null} text the cited section, or null when the editor cannot read it
 * @property {boolean} [truncated] the section is longer than the excerpt
 * @property {string} [read] how the agent reads the section itself when text is null
 */

/**
 * @param {string} line
 */
let indent = (line) => line.length - line.trimStart().length;

/**
 * @param {string} line
 */
let headingLevel = (line) => /^(#{1,6})\s/.exec(line)?.[1].length ?? 0;

/**
 * The section of a document an anchor names: a `RULE: <anchor>` line or a heading naming it first, else the first
 * line naming it. A heading's section runs to the next heading of its level or above; a line's section runs to its next
 * sibling (list item, rule or bold lead-in) or heading.
 *
 * @param {string} text
 * @param {string} anchor
 * @returns {{ text: string, truncated: boolean } | null}
 */
export function sectionOf(text, anchor) {
  let lines = text.split('\n');
  let start = lines.findIndex((line) => line.trim() === `RULE: ${anchor}`);
  if (start < 0) start = lines.findIndex((line) => headingLevel(line) && line.includes(anchor));
  if (start < 0) start = lines.findIndex((line) => line.includes(anchor));
  if (start < 0) return null;
  let level = headingLevel(lines[start]);
  let base = indent(lines[start]);
  // A line's sibling: the next list item when it is one, else the next rule or bold lead-in, at its indent or less.
  let sibling = LIST_ITEM.test(lines[start]) ? LIST_ITEM : LEAD_IN;
  let inside = level
    ? (line) => !headingLevel(line) || headingLevel(line) > level
    : (line) => !headingLevel(line) && !(line.trim() && indent(line) <= base && sibling.test(line));
  let end = start + 1;
  while (end < lines.length && inside(lines[end])) end += 1;
  let section = lines.slice(start, end).join('\n').trimEnd();
  return {
    text: section.slice(0, EXCERPT_LIMIT),
    truncated: section.length > EXCERPT_LIMIT,
  };
}

/**
 * A file under `root`, or null when the path escapes it or names no file.
 *
 * @param {string} root
 * @param {string} path
 */
function fileInside(root, path) {
  let base = resolve(root);
  let target = resolve(base, path);
  if (!target.startsWith(`${base}${sep}`) || !existsSync(target) || !statSync(target).isFile()) return null;
  return target;
}

/**
 * @param {KnowledgeOptions} [options]
 * @returns {(reference: { doc: string, anchor: string }) => Knowledge}
 */
export function createKnowledgeReader({ teamMemory, teamMemoryEntry } = {}) {
  /**
   * @param {string} path
   * @param {string} anchor
   * @param {boolean} copied the local copy has the document but not the section, so it may be older than the source
   */
  let teamMemoryRead = (path, anchor, copied) => [
    copied
      ? `Team Memory document ${path}, section ${anchor}: the editor's local copy of the document has no such section; it may be out of date.`
      : `Team Memory document ${path}, section ${anchor}: the editor has no local copy of it.`,
    `Read it yourself through your Team Memory access${teamMemoryEntry ? ` (entry point ${teamMemoryEntry})` : ''}: the documents are named by their paths.`,
    'If you cannot reach it, say so and work from the catalog item\'s summary.',
  ].join(' ');

  return ({ doc, anchor }) => {
    let source = doc.startsWith(ROBLA_PREFIX) ? 'robla' : doc.startsWith(TEAM_MEMORY_PREFIX) ? 'team-memory' : 'other';
    let path = doc.slice(doc.indexOf(':') + 1);
    let file = source === 'robla' ? fileInside(ROBLA_ROOT, path)
      : source === 'team-memory' && teamMemory ? fileInside(teamMemory, path) : null;
    let section = file ? sectionOf(readFileSync(file, 'utf8'), anchor) : null;
    if (section) {
      return {
        doc,
        anchor,
        source,
        text: section.text,
        ...(section.truncated ? { truncated: true } : {}),
      };
    }
    return {
      doc,
      anchor,
      source,
      text: null,
      read: source === 'team-memory' ? teamMemoryRead(path, anchor, Boolean(file)) : `${doc} has no section ${anchor} the editor can read.`,
    };
  };
}
