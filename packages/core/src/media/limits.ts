/**
 * What media the application takes in, whatever the container: how long, how large and how fast
 * a video may be before it is refused, or scaled down when it is converted, and how long a plain
 * sound file may be before it is converted to a container that is read a part at a time. There
 * is no limit on the bytes of a file: it is read a part at a time.
 */

export const MEDIA_LIMITS = Object.freeze({
  /** The longest file taken, ms (a guard against corrupt lengths, not a working limit). */
  durationMs: 12 * 60 * 60 * 1000,
  /** The most pixels on a side; a larger video is converted and scaled down. */
  side: 3840,
  /** The most frames a second; a faster video is converted to this. */
  fps: 240,
  /** The most frames a file may hold: 12 hours at 240 frames a second. */
  frames: 12 * 60 * 60 * 240,
  /** A plain WAV, MP3, Ogg or FLAC file is decoded whole: a longer one is converted, ms. */
  wholeSoundMs: 60 * 60 * 1000,
  /** The most sound tracks of a file that are used (the first ones; the others are left out). */
  soundTracks: 16,
  /** The most boxes or elements of a file visited to inspect it (a recording of hours has tens of thousands of fragments). */
  parts: 10_000_000,
});
