/**
 * What media the application takes in, whatever the container: how long, how large and how fast
 * a video may be before it is refused, or scaled down when it is converted, and how long a plain
 * sound file may be before it is converted to a container that is read a part at a time. There
 * is no limit on the bytes of a file: it is read a part at a time.
 */

/**
 * The free space a write leaves on the disk beyond the bytes written: 5 % of them, at least
 * 100 MB. The disk is shared (with the settings, the cache and other programs), and the file
 * system needs room of its own for the folders and files written.
 */
export function spaceMargin(bytes: number): number {
  return Math.max(Math.ceil(bytes * 0.05), 100 * 1024 * 1024);
}

/** What the refusal of a file that is too long says: the longest file is the longest video the program makes. */
export const TOO_LONG = 'longer than 6 hours, the longest video this program makes';

export const MEDIA_LIMITS = Object.freeze({
  /**
   * The longest file taken, ms: the longest video the program makes (`MAX_VIDEO_MS` of the time
   * line, which a test keeps equal), so that a file placed from the start is whole (placed later, the end of the video cuts it
   * and the notice says so).
   */
  durationMs: 6 * 60 * 60 * 1000,
  /** The most pixels on a side; a larger video is converted and scaled down. */
  side: 3840,
  /** The most frames a second; a faster video is converted to this. */
  fps: 240,
  /** The most frames a file may hold: the longest file at 240 frames a second. */
  frames: 6 * 60 * 60 * 240,
  /** A plain WAV, MP3, Ogg or FLAC file is decoded whole: a longer one is converted, ms. */
  wholeSoundMs: 60 * 60 * 1000,
  /** The most sound tracks of a file that are used (the first ones; the others are left out). */
  soundTracks: 16,
  /** The most boxes or elements of a file visited to inspect it (a recording of hours has tens of thousands of fragments). */
  parts: 10_000_000,
});
