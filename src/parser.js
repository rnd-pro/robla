export const SHOWMD_V1_VERSION = 'v1';
export const SHOWMD_V1_INTENTS = Object.freeze(['go', 'show', 'mark', 'do', 'media', 'select']);
export const SHOWMD_V1_POLICIES = Object.freeze(['required', 'optional']);
export const SHOWMD_V1_NARRATION_MODES = Object.freeze(['text', 'tts', 'audio']);
export const SHOWMD_V1_UNDERLINE = 'as:underline';

const SCENE_HEADING_RE = /^##\s+\[([^\]|]+?)\s*(?:\|([^\]]*))?\]\s*(.*)$/u;
const COMMENT_RE = /<!--([\s\S]*?)-->/gu;
const OPTION_RE = /^([a-z][a-zA-Z-]*):(?:"([^"]+)"|([^"\s]\S*))$/u;
const TOKEN_RE = /[a-z][a-zA-Z-]*:"[^"]*"|\S+/gu;

/**
 * @typedef {{ line: number, message: string }} ShowMdV1Error
 * @typedef {{
 *   intent: string,
 *   target: string,
 *   argument: string | undefined,
 *   policy: string | undefined,
 *   options: Record<string, string>,
 *   wordIndex: number,
 *   endWordIndex: number | null,
 *   line: number,
 * }} ShowMdV1Anchor
 */

/**
 * @param {string} source
 * @returns {{ frontmatter: Record<string, string>, bodyStartLine: number, errors: ShowMdV1Error[] }}
 */
export function readShowMdFrontmatter(source) {
  let normalized = String(source ?? '').replace(/\r\n/gu, '\n');
  let lines = normalized.split('\n');
  let errors = [];
  let frontmatter = {};
  if (lines[0]?.trim() !== '---') {
    errors.push({ line: 1, message: 'missing frontmatter: the file must start with "---"' });
    return { frontmatter, bodyStartLine: 0, errors };
  }
  for (let index = 1; index < lines.length; index += 1) {
    let line = lines[index].trim();
    if (line === '---') return { frontmatter, bodyStartLine: index + 1, errors };
    let match = /^([a-zA-Z][a-zA-Z0-9_-]*):\s*(.*)$/u.exec(line);
    if (match) frontmatter[match[1]] = match[2].trim();
  }
  errors.push({ line: 1, message: 'frontmatter is not closed by "---"' });
  return { frontmatter, bodyStartLine: lines.length, errors };
}

/**
 * @param {string} text
 * @returns {{
 *   frontmatter: Record<string, string>,
 *   scene: null | {
 *     id: string,
 *     mode: string,
 *     title: string,
 *     heading: number,
 *     audio: { path: string, line: number } | null,
 *     align: { path: string, line: number } | null,
 *     words: Array<{ text: string, line: number }>,
 *     anchors: ShowMdV1Anchor[],
 *   },
 *   errors: ShowMdV1Error[],
 * }}
 */
export function parseShowMdV1(text) {
  let source = String(text ?? '').replace(/\r\n/gu, '\n');
  let { frontmatter, bodyStartLine, errors } = readShowMdFrontmatter(source);
  if (frontmatter.showmd !== SHOWMD_V1_VERSION) {
    errors.push({
      line: 1,
      message: `frontmatter must declare showmd: ${SHOWMD_V1_VERSION} (found "${frontmatter.showmd ?? ''}")`,
    });
    return { frontmatter, scene: null, errors };
  }

  let lines = source.split('\n');
  let state = {
    scene: null,
    openSelect: null,
    headings: 0,
  };

  for (let index = bodyStartLine; index < lines.length; index += 1) {
    let lineNo = index + 1;
    let line = lines[index].trim();
    if (!line) continue;
    if (line.startsWith('##')) {
      state.headings += 1;
      if (state.headings > 1) {
        errors.push({ line: lineNo, message: 'a v1 file holds exactly one scene' });
        break;
      }
      let heading = parseHeading(line, lineNo);
      if (!heading) {
        errors.push({ line: lineNo, message: 'scene heading must be "## [id | mode=...] title"' });
        continue;
      }
      state.scene = {
        id: heading.id,
        mode: heading.mode,
        title: heading.title,
        heading: lineNo,
        audio: null,
        align: null,
        words: [],
        anchors: [],
      };
      continue;
    }
    if (!state.scene) continue;
    if (line.startsWith('@audio ')) {
      state.scene.audio = { path: line.slice('@audio '.length).trim(), line: lineNo };
      continue;
    }
    if (line.startsWith('@align ')) {
      state.scene.align = { path: line.slice('@align '.length).trim(), line: lineNo };
      continue;
    }
    parseNarrationLine(line, lineNo, state, errors);
  }

  if (!state.scene) {
    errors.push({ line: bodyStartLine + 1, message: 'the file has no scene heading "## [id | ...]"' });
    return { frontmatter, scene: null, errors };
  }
  if (state.openSelect) {
    errors.push({ line: state.openSelect.line, message: '@select is not closed by /select' });
  }
  let { scene } = state;
  if (!scene.words.length) {
    errors.push({ line: scene.heading, message: `scene "${scene.id}" has no narration` });
  }
  for (let anchor of scene.anchors) {
    if (anchor.wordIndex >= scene.words.length) {
      errors.push({ line: anchor.line, message: `@${anchor.intent} has no spoken word after it` });
    }
  }
  return { frontmatter, scene, errors: errors.sort((a, b) => a.line - b.line) };
}

function parseHeading(line, lineNo) {
  let match = SCENE_HEADING_RE.exec(line);
  if (!match) return null;
  let id = match[1].trim();
  if (!id) return null;
  let mode = 'read';
  for (let part of String(match[2] || '').split('|')) {
    let [key, value] = part.split('=').map((token) => token.trim());
    if (key === 'mode' && value) mode = value;
  }
  return { id, mode, title: match[3].trim() || id, line: lineNo };
}

function parseNarrationLine(line, lineNo, state, errors) {
  let last = 0;
  // Punctuation glued to a cue on both sides (`word<!-- /select -->.`) belongs to the word before it.
  let glued = false;
  COMMENT_RE.lastIndex = 0;
  let match;
  while ((match = COMMENT_RE.exec(line))) {
    let before = line.slice(last, match.index);
    addSpeech(before, lineNo, state.scene, errors, glued);
    glued = /\S$/u.test(before) || (glued && before === '');
    handleCommand(match[1].trim(), lineNo, state, errors);
    last = COMMENT_RE.lastIndex;
  }
  addSpeech(line.slice(last), lineNo, state.scene, errors, glued);
}

function addSpeech(text, lineNo, scene, errors, glued = false) {
  if (text.includes('<!--') || text.includes('-->')) {
    errors.push({ line: lineNo, message: 'malformed comment: "<!--" and "-->" must be on the same line' });
    return;
  }
  let words = text.split(/\s+/u);
  if (glued && /^[^\p{L}\p{N}]/u.test(words[0]) && scene.words.length) {
    scene.words.at(-1).text += words.shift();
  }
  for (let word of words.filter(Boolean)) {
    scene.words.push({ text: word, line: lineNo });
  }
}

function checkArgument(intent, argument) {
  if (argument === undefined) {
    if (intent === 'do') return '@do needs an action';
    if (intent === 'media') return '@media needs a mode';
    return '';
  }
  if (intent === 'go' || intent === 'show') return `@${intent} takes no argument`;
  if (intent === 'mark' || intent === 'select') {
    return argument === SHOWMD_V1_UNDERLINE ? '' : `@${intent} argument must be ${SHOWMD_V1_UNDERLINE}`;
  }
  return '';
}

function handleCommand(body, lineNo, state, errors) {
  let { scene } = state;
  if (body === '/select') {
    let open = state.openSelect;
    if (!open) {
      errors.push({ line: lineNo, message: 'orphan /select without an open @select' });
      return;
    }
    state.openSelect = null;
    open.endWordIndex = scene.words.length;
    if (open.endWordIndex <= open.wordIndex) {
      errors.push({ line: open.line, message: '@select phrase is empty' });
      return;
    }
    scene.anchors.push(open);
    return;
  }
  if (!body.startsWith('@')) {
    errors.push({ line: lineNo, message: `malformed comment "<!-- ${body} -->": expected @intent or /select` });
    return;
  }
  let parts = body.slice(1).match(TOKEN_RE) || [];
  let [intent, target, ...rest] = parts;
  if (!SHOWMD_V1_INTENTS.includes(intent)) {
    errors.push({ line: lineNo, message: `unknown intent "@${intent || ''}"` });
    return;
  }
  if (!target) {
    errors.push({ line: lineNo, message: `@${intent} needs a target` });
    return;
  }
  let policy;
  let positional = [];
  let options = {};
  for (let token of rest) {
    let option = OPTION_RE.exec(token);
    if (!option || option[1] === 'as') {
      positional.push(token);
      continue;
    }
    let [, key, quotedValue, plainValue] = option;
    let value = quotedValue ?? plainValue;
    if (key === 'policy') {
      if (policy !== undefined) {
        errors.push({ line: lineNo, message: `@${intent} takes at most one policy:` });
        return;
      }
      policy = value;
      continue;
    }
    if (Object.hasOwn(options, key)) {
      errors.push({ line: lineNo, message: `@${intent} repeats ${key}:` });
      return;
    }
    options[key] = value;
  }
  if (positional.length > 1) {
    errors.push({ line: lineNo, message: `@${intent} takes at most one argument` });
    return;
  }
  if (policy !== undefined && !SHOWMD_V1_POLICIES.includes(policy)) {
    errors.push({ line: lineNo, message: `unknown policy "${policy}"` });
    return;
  }
  let argument = positional[0];
  let argumentError = checkArgument(intent, argument);
  if (argumentError) {
    errors.push({ line: lineNo, message: argumentError });
    return;
  }
  let cue = {
    intent,
    target,
    argument,
    policy,
    options,
    wordIndex: scene.words.length,
    endWordIndex: null,
    line: lineNo,
  };
  if (intent === 'select') {
    if (state.openSelect) {
      errors.push({
        line: lineNo,
        message: `nested @select (outer @select opened at line ${state.openSelect.line})`,
      });
      return;
    }
    state.openSelect = cue;
    return;
  }
  scene.anchors.push(cue);
}
