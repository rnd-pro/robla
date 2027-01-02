/** Normalized weights sampled for each expression. */
export const EXPRESSION_LEVELS = [
  .35,
  .68,
  1,
];

/** Expression order in the registered field texture. */
export const EXPRESSIONS = [
  'warm',
  'surprise',
  'curious',
  'concern',
  'focus',
];

/** @returns {Array<{ expression: string, weight: number, poses: string[] }>} */
export function portraitTargets() {
  return EXPRESSIONS.flatMap(expression => EXPRESSION_LEVELS.map(weight => ({
    expression,
    weight,
    poses: [
      'rest',
      'left',
      'right',
      'speaking',
      'blink',
    ],
  })));
}

const muscles = [
  'open',
  'blink',
  'weight',
];

const angles = [
  'yaw',
  'pitch',
  'roll',
];

const axes = [
  ...muscles,
  ...angles,
];

function checkSample(sample, index) {
  if (!sample || !Number.isFinite(sample.ms) || sample.ms < 0
    || typeof sample.take !== 'string' || !sample.take.trim()
    || !axes.every(key => Number.isFinite(sample[key]))
    || muscles.some(key => sample[key] < 0 || sample[key] > 1)
    || angles.some(key => Math.abs(sample[key]) > Math.PI)
    || (sample.weight && !EXPRESSIONS.includes(sample.expression))) {
    throw new Error('Invalid portrait sample at frame ' + index);
  }
}

/**
 * @param {Array<{ take: string, ms: number, yaw: number, pitch: number, roll: number,
 *   open: number, blink: number, weight: number, expression?: string }>} samples
 * @returns {{ samples: number, frames: object[], peaks: object, missing: string[],
 *   warnings: string[], warningCount: number }}
 */
export function reviewMotion(samples) {
  if (!Array.isArray(samples) || !samples.length) throw new Error('Expected recorded pose samples');
  let seen = new Set();
  let peaks = {};
  let previous = new Map();
  let warnings = [];
  let frames = [];
  for (let [
    index,
    sample,
  ] of samples.entries()) {
    checkSample(sample, index);
    let last = previous.get(sample.take);
    previous.set(sample.take, sample);
    if (last && sample.ms <= last.ms) throw new Error('Time must increase within ' + sample.take);
    if (last && sample.ms - last.ms > 100) warnings.push('Gap at frame ' + index);
    for (let key of angles) {
      if (last && Math.abs(sample[key] - last[key]) > .08) {
        warnings.push(key + ' jump at frame ' + index);
      }
    }
    let mark = label => {
      if (seen.has(label)) return;
      seen.add(label);
      frames.push({
        label,
        index,
        take: sample.take,
        ms: sample.ms,
      });
    };
    if (sample.yaw <= -.1) mark('left');
    if (sample.yaw >= .1) mark('right');
    if (sample.blink >= .9) mark('blink');
    if (sample.open <= .03) mark('closed');
    if (sample.open >= .35) mark('open');
    if (sample.weight > 0) {
      peaks[sample.expression] = Math.max(peaks[sample.expression] ?? 0, sample.weight);
      for (let level of EXPRESSION_LEVELS) {
        if (Math.abs(sample.weight - level) > .025) continue;
        let label = sample.expression + ' ' + level + ' ';
        if (sample.open <= .03 && sample.blink < .1 && Math.abs(sample.yaw) < .03) {
          mark(label + 'rest');
        }
        if (sample.yaw <= -.1) mark(label + 'left');
        if (sample.yaw >= .1) mark(label + 'right');
        if (sample.open >= .35) mark(label + 'speaking');
        if (sample.blink >= .9) mark(label + 'blink');
      }
    }
  }
  let required = [
    'left',
    'right',
    'blink',
    'closed',
    'open',
    ...portraitTargets().flatMap(({
      expression,
      weight,
      poses,
    }) =>
      poses.map(pose => expression + ' ' + weight + ' ' + pose)),
  ];
  if (previous.size === samples.length) warnings.push('No consecutive samples in a take');
  return {
    samples: samples.length,
    frames,
    peaks,
    missing: required.filter(label => !seen.has(label)),
    warnings: warnings.slice(0, 12),
    warningCount: warnings.length,
  };
}
