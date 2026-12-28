import riopla from 'symbiote-engine/packs/transform/riopla-adapt.handler.js';

/** @param {string} text */
async function argentineReadings(text) {
  let tokens = text.match(/\p{L}+/gu) ?? [];
  if (!tokens.length) return {};
  let response = await riopla.lifecycle.execute({ text: tokens.join(' ') }, { operation: 'adapt-rioplatense' });
  let adapted = response.result?.adapted?.split(' ');
  // An unaligned response cannot safely annotate the source. Preserve the
  // original pronunciation, as for a line with no applicable words.
  if (!adapted || adapted.length !== tokens.length) return {};
  let readings = {};
  tokens.forEach((word, i) => {
    if (adapted[i] && word !== adapted[i]) readings[word] = adapted[i];
  });
  return readings;
}

/**
 * Prepare a copy for scene.speak(). Only Argentinian Spanish opts into the
 * phonetic hints. A pronunciation supplied by the author always wins.
 * @template {{ text: string, lang?: string, dictionary?: Record<string, string> }} T
 * @param {{ lines: T[] }} script
 * @param {{ rioplatense?: boolean }} [options]
 */
export async function prepareSceneSpeech(script, { rioplatense = false } = {}) {
  let lines = await Promise.all(script.lines.map(async line => {
    if (!rioplatense || line.lang?.toLowerCase().replace('_', '-') !== 'es-ar') return { ...line };
    let readings = await argentineReadings(line.text);
    return { ...line, dictionary: { ...readings, ...line.dictionary } };
  }));
  return { ...script, lines };
}
