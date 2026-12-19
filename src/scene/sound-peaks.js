// The outline of a sound clip for drawing its waveform: the loudest sample of each short slice, kept as one byte per
// slice and written as base64, so a library lists it beside the file and an editor draws a clip without fetching it.

/** Slices per second of a clip's outline. */
export const PEAKS_PER_SECOND = 50;

/**
 * The outline of decoded samples: per slice, the largest absolute sample of any channel, 0..255, as base64.
 *
 * @param {ArrayLike<number>[]} channels samples in -1..1
 * @param {number} sampleRate
 */
export function clipPeaks(channels, sampleRate) {
  let length = channels[0]?.length ?? 0;
  let slice = sampleRate / PEAKS_PER_SECOND;
  let bytes = new Uint8Array(Math.ceil(length / slice));
  for (let index = 0; index < bytes.length; index += 1) {
    let peak = 0;
    let end = Math.min(length, Math.round((index + 1) * slice));
    for (let at = Math.round(index * slice); at < end; at += 1) {
      for (let channel of channels) peak = Math.max(peak, Math.abs(channel[at]));
    }
    bytes[index] = Math.round(Math.min(1, peak) * 255);
  }
  let text = '';
  for (let byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/**
 * An outline back as levels 0..1 per slice.
 *
 * @param {string} peaks
 */
export function peakLevels(peaks) {
  return Array.from(atob(peaks), (char) => char.charCodeAt(0) / 255);
}
