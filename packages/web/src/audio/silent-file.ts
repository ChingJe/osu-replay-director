/**
 * What counts as a sound that is silent on purpose. Beatmaps and skins mute a sound with a `.wav`
 * that holds no or only a few frames; the player and the export both leave such a file out
 * without calling it broken.
 */

/** Decoded samples shorter than this (seconds) are treated as silence. */
const MIN_AUDIBLE_DURATION = 0.001;

/** True for a decoded sound too short to hear (or of no length). */
export function isInaudible(durationSeconds: number): boolean {
  return !(durationSeconds >= MIN_AUDIBLE_DURATION);
}

/**
 * True for a file that is empty on purpose: no bytes, or a complete WAV header whose `data` chunk
 * has size 0 and nothing after it. A file cut short before its `data` chunk is broken, and so is
 * one whose `data` size is 0 but that has more bytes after it (a streaming writer's placeholder).
 */
export function isSilentFile(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength === 0) return true;
  if (bytes.byteLength < 12) return false;
  const view = new DataView(bytes);
  const tag = (at: number): string =>
    String.fromCharCode(
      view.getUint8(at),
      view.getUint8(at + 1),
      view.getUint8(at + 2),
      view.getUint8(at + 3),
    );
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return false;
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'data') return size === 0 && at + 8 === bytes.byteLength;
    at += 8 + size + (size % 2);
  }
  // Ended before a data chunk: cut short.
  return false;
}
