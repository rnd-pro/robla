const TRACE_SAMPLE_MS = 150;

/**
 * The rig's optional diagnostics sink `onTrace(type, data)`: state changes and a periodic state sample, so a bug in
 * the motion can be read back afterwards. A resting rig adds nothing to the log.
 *
 * @param {((type: string, data: object) => void) | null} onTrace
 */
export function createRigTrace(onTrace) {
  let lastAt = 0;
  let lastSample = null;
  let lastPhase = 'idle';
  let trace = (type, data) => { if (typeof onTrace === 'function') onTrace(type, data); };
  /**
   * @param {number} time
   * @param {{ phase: string, index: number }} free the free arm
   * @param {() => any} sampleNow the state sample of this frame
   */
  let frame = (time, free, sampleNow) => {
    if (!onTrace) return;
    if (free.phase !== lastPhase) {
      trace('free-arm', { from: lastPhase, to: free.phase, arm: free.index });
      lastPhase = free.phase;
    }
    if (time - lastAt < TRACE_SAMPLE_MS) return;
    lastAt = time;
    let sample = sampleNow();
    // Sample only when it moved or one of its discrete states changed.
    let moved = !lastSample
      || Math.hypot(sample.x - lastSample.x, sample.y - lastSample.y) > 2
      || (sample.clawDist !== null && Math.abs(sample.clawDist - (lastSample.clawDist ?? -999)) > 2)
      || ['active', 'free', 'side', 'grip', 'selection', 'docked', 'drag']
        .some((key) => sample[key] !== lastSample[key])
      || Boolean(sample.cloud) !== Boolean(lastSample.cloud)
      || (sample.cloud && lastSample.cloud
        && Math.hypot(sample.cloud.x - lastSample.cloud.x, sample.cloud.y - lastSample.cloud.y) > 4);
    if (moved) {
      lastSample = sample;
      trace('state', sample);
    }
  };
  return {
    trace,
    frame,
  };
}
