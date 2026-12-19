// What the sound lanes of the Scene workspace draw: each source's plays in the first pass of the scene, at the times
// the player plays them (the same seeded draws), with each clip's waveform outline, beside the actors' line and
// gesture cues they are heard with. Pure.
import { playsOf, windowOf } from '../../scene/sound-timeline.js';

/** How long a gesture source is drawn after its actor's gesture cue: about the length of the greeting wave. */
export const GESTURE_SPAN_MS = 2000;

/**
 * @typedef {{ atMs: number, durationMs: number, clip: string, gain: number, peaks: string | null, expected?: boolean }} SoundLanePlay
 * @typedef {{ key: string, id: string, track: string, label: string, trigger: string, plays: SoundLanePlay[] }} SoundLane
 * @typedef {{ key: string, atMs: number, kind: 'line' | 'gesture', actor: string, label: string }} SoundLaneCue
 */

/**
 * Each clip's waveform outline: the scene folder file that registers it, when the library ships that file.
 *
 * @param {any} sounds scene.sounds
 * @returns {Map<string, string>}
 */
export function peaksByClip(sounds) {
  return new Map((sounds?.files ?? []).filter((file) => file.clip && file.peaks).map((file) => [file.clip, file.peaks]));
}

/**
 * The cues the sounds are heard with: lines (speech, which ducks the ducked tracks) and gestures, in time order.
 *
 * @param {any} doc
 * @returns {SoundLaneCue[]}
 */
export function laneCues(doc) {
  return (doc.cues ?? [])
    .filter((cue) => cue.kind === 'line' || cue.kind === 'gesture')
    .map((cue) => ({
      key: `cue:${cue.id}`,
      atMs: cue.atMs,
      kind: cue.kind,
      actor: cue.actor,
      label: cue.kind === 'line' ? cue.turn : String(cue.value),
    }))
    .sort((a, b) => a.atMs - b.atMs);
}

/**
 * The lanes of a scene's sound, one per source in the order of its track: a loop tiled from its window's start, a
 * one-shot at each seeded or set time (its length follows its pitch), and a gesture source after each gesture cue of
 * its actor (`expected`: it sounds only as the drawn arm moves).
 *
 * @param {any} doc
 * @param {Map<string, string>} peaks by clip id
 * @param {(trackId: string) => string} trackLabel
 * @returns {SoundLane[]}
 */
export function soundLanes(doc, peaks, trackLabel) {
  let sound = doc.sound;
  if (!sound) return [];
  let clipOf = (id) => sound.clips.find((clip) => clip.id === id);
  let play = (atMs, clipId, gain, rate = 1) => ({
    atMs,
    durationMs: (clipOf(clipId)?.durationMs ?? 0) / rate,
    clip: clipId,
    gain,
    peaks: peaks.get(clipId) ?? null,
  });
  let playsBy = {
    loop: (source) => {
      let clip = clipOf(source.clips[0]);
      if (!clip?.durationMs) return [];
      let { fromMs, toMs } = windowOf(doc, source);
      let tiles = [];
      // In the first pass a loop starts its clip at its window's start (loopOffsetMs).
      for (let atMs = fromMs; atMs < toMs; atMs += clip.durationMs) tiles.push(play(atMs, clip.id, source.gain ?? 1));
      return tiles;
    },
    gesture: (source) => (doc.cues ?? [])
      .filter((cue) => cue.kind === 'gesture' && cue.actor === source.bind)
      .map((cue) => ({
        ...play(cue.atMs, source.clips[0], source.gain ?? 1),
        durationMs: GESTURE_SPAN_MS,
        expected: true,
      })),
    once: (source) => playsOf(doc, source, 0).map((entry) => play(entry.atMs, entry.clip, entry.gain, entry.rate)),
  };
  return sound.tracks.flatMap((track) => sound.sources.filter((source) => source.track === track.id).map((source) => {
    let kind = source.trigger === 'gesture' ? 'gesture' : source.trigger === 'start' && source.loop ? 'loop' : 'once';
    return {
      key: `sound:${source.id}`,
      id: source.id,
      track: track.id,
      label: `${source.id} (${trackLabel(track.id)})`,
      trigger: source.trigger,
      plays: playsBy[kind](source),
    };
  }));
}
