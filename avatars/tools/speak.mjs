// One spoken line for a character with the voice model of the avatar workflow, google/gemini-2.5-pro-tts through
// OpenRouter. It is the workflow's only paid call: it sends only with --send, refuses when the key's remaining limit
// is under --reserve, and reports the key's usage before and after (OpenRouter's key endpoint, which costs nothing).
// The key comes from OPENROUTER_API_KEY and is never printed.
//   node avatars/tools/speak.mjs --voice Puck --out voice/hello.wav --text "Hi!" [--style "..."] [--send]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';

const MODEL = 'google/gemini-2.5-pro-tts';
const API = 'https://openrouter.ai/api/v1';

let { values: options } = parseArgs({
  options: {
    voice: {
      type: 'string',
    },
    out: {
      type: 'string',
    },
    text: {
      type: 'string',
    },
    style: {
      type: 'string',
    },
    reserve: {
      type: 'string',
      default: '0.01',
    },
    send: {
      type: 'boolean',
      default: false,
    },
  },
});

if (!options.voice || !options.out || !options.text) {
  process.stderr.write('speak.mjs needs --voice, --out and --text\n');
  process.exit(2);
}

let request = {
  model: MODEL,
  voice: options.voice,
  input: options.text,
  response_format: 'wav',
  ...(options.style ? {
    instructions: options.style,
  } : {}),
};

if (!options.send) {
  process.stdout.write(`not sent (add --send to pay for it): ${JSON.stringify(request)}\n`);
  process.exit(0);
}

let key = process.env.OPENROUTER_API_KEY;
if (!key) {
  process.stderr.write('OPENROUTER_API_KEY is not set\n');
  process.exit(2);
}
let headers = {
  Authorization: `Bearer ${key}`,
};

/** The key's spending so far and what its limit leaves (null without a limit), in USD. */
async function keyUsage() {
  let response = await fetch(`${API}/key`, {
    headers,
  });
  if (!response.ok) throw new Error(`key check: ${response.status} ${await response.text()}`);
  let { data } = await response.json();
  return {
    usage: data.usage,
    remaining: data.limit_remaining ?? null,
  };
}

let before = await keyUsage();
if (before.remaining !== null && before.remaining < Number(options.reserve)) {
  process.stderr.write(`stopped: the key has USD ${before.remaining} left, under the reserve of USD ${options.reserve}\n`);
  process.exit(3);
}
let response = await fetch(`${API}/audio/speech`, {
  method: 'POST',
  headers: {
    ...headers,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(request),
});
if (!response.ok) {
  process.stderr.write(`${response.status} ${await response.text()}\n`);
  process.exit(1);
}
mkdirSync(dirname(options.out), {
  recursive: true,
});
writeFileSync(options.out, Buffer.from(await response.arrayBuffer()));
let after = await keyUsage();
process.stdout.write(`${options.out}: ${MODEL}, key usage USD ${before.usage} -> ${after.usage}${after.remaining === null ? '' : `, USD ${after.remaining} left`}\n`);
