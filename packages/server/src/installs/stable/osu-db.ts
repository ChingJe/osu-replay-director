/**
 * Parser of osu! stable's beatmap database, `osu!.db`.
 *
 * The layout follows the "Legacy database file structure" page of the ppy/osu
 * GitHub wiki (https://github.com/ppy/osu/wiki/Legacy-database-file-structure).
 * Everything is little-endian. A string is a 0x00 byte (null) or a 0x0b byte,
 * a ULEB128 length and that many UTF-8 bytes.
 *
 * The parser is a pure function of the file's bytes and is strict: every
 * length is checked against the bytes that are left, counts are bounded, and
 * the file must end exactly after the last field. A file it cannot read
 * completely is rejected as a whole (`OsuDbFormatError`), so a caller never
 * works from a half-understood index and can fall back to scanning the Songs
 * folder instead.
 */

import { mainBpm } from '@ord/core';
import type { BeatLengthPoint } from '@ord/core';

/** The newest database version this parser was checked against. */
export const LATEST_KNOWN_OSU_DB_VERSION = 20_260_924;

/** Before this version AR, CS, HP and OD are bytes, there are no star ratings and there is one more short. */
const FIRST_FLOAT_DIFFICULTY_VERSION = 20_140_609;
/** Before this version every entry starts with its size in bytes. */
const FIRST_UNSIZED_ENTRY_VERSION = 20_191_106;

/** Versions are build dates (`YYYYMMDD`); anything else is not an `osu!.db`. */
const MIN_VERSION = 20_000_000;
const MAX_VERSION = 99_999_999;

/** No real database comes close; a larger count means the file is not one. */
const MAX_ENTRY_COUNT = 1_000_000;
/** Longer than any name, tag list or path in a real database. */
const MAX_STRING_BYTES = 64 * 1024;

/** The only game mode that is kept (osu!standard). */
const MODE_OSU = 0;

const STRING_NULL = 0x00;
const STRING_PRESENT = 0x0b;
const PAIR_INT = 0x08;
const PAIR_DOUBLE = 0x0d;
const PAIR_FLOAT = 0x0c;
/** A timing point: f64 beat length, f64 offset, bool uninherited. */
const TIMING_POINT_BYTES = 17;

/**
 * The shortest decimal number that is the same single-precision value: stable stores the
 * difficulty settings as floats, so 9.2 reads back as 9.199999809265137 otherwise.
 */
export function shortestFloat32(value: number): number {
  if (!Number.isFinite(value)) return value;
  for (let digits = 1; digits <= 9; digits++) {
    const candidate = Number(value.toPrecision(digits));
    if (Math.fround(candidate) === value) return candidate;
  }
  return value;
}

/** What an `osu!.db` entry says about one osu!standard difficulty. */
export interface OsuDbBeatmap {
  /** The beatmap set's folder, relative to the Songs folder (as stable wrote it). */
  folder: string;
  /** The `.osu` file's name inside the folder. */
  osuFile: string;
  /** MD5 of the `.osu` file, lower-case hex. */
  md5: string;
  title: string;
  artist: string;
  creator: string;
  /** The difficulty name. */
  version: string;
  /** The audio file's name as the `.osu` gives it (its case may differ from the file's). */
  audio: string;
  /** Where the song preview starts, in milliseconds; -1 when the beatmap sets none. */
  previewTime: number;
  ar: number;
  cs: number;
  hp: number;
  od: number;
  /** The total time in milliseconds, as stable computed it. */
  totalTimeMs: number;
  /** Circles, sliders and spinners. */
  objectCount: number;
  /** The online beatmap set id; 0 or negative when the set is not submitted. */
  beatmapSetId: number;
  /** The main BPM from the timing points (see `mainBpm` in `@ord/core`); null without a red line. */
  bpm: number | null;
}

export interface OsuDb {
  version: number;
  /** The number of folders in the Songs folder, as the header gives it. */
  folderCount: number;
  /** Entries of every mode. */
  entryCount: number;
  /** The osu!standard entries with a valid MD5, in file order. */
  beatmaps: OsuDbBeatmap[];
  /** osu!standard entries left out because their MD5 is not 32 hexadecimal digits. */
  invalidMd5Count: number;
}

/** The file is not an `osu!.db` this parser can read completely. */
export class OsuDbFormatError extends Error {
  /** The version in the header; null when the file is too short to have one. */
  readonly version: number | null;

  constructor(message: string, version: number | null) {
    super(message);
    this.name = 'OsuDbFormatError';
    this.version = version;
  }
}

const utf8 = new TextDecoder('utf-8');

class Reader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  position = 0;
  version: number | null = null;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.position;
  }

  fail(message: string): OsuDbFormatError {
    return new OsuDbFormatError(`${message} (offset ${this.position})`, this.version);
  }

  private take(length: number, what: string): number {
    if (length > this.remaining) throw this.fail(`The file ends in the middle of ${what}`);
    const start = this.position;
    this.position += length;
    return start;
  }

  skip(length: number, what: string): void {
    this.take(length, what);
  }

  byte(what: string): number {
    return this.view.getUint8(this.take(1, what));
  }

  int16(what: string): number {
    return this.view.getInt16(this.take(2, what), true);
  }

  int32(what: string): number {
    return this.view.getInt32(this.take(4, what), true);
  }

  float32(what: string): number {
    return this.view.getFloat32(this.take(4, what), true);
  }

  float64(what: string): number {
    return this.view.getFloat64(this.take(8, what), true);
  }

  private uleb128(what: string): number {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = this.byte(what);
      value += (byte & 0x7f) * scale;
      if ((byte & 0x80) === 0) return value;
      scale *= 128;
      if (scale > 2 ** 28) throw this.fail(`The length of ${what} is too large`);
    }
  }

  /** The bounds of a string's bytes; null for a null string. */
  private stringBytes(what: string): { start: number; length: number } | null {
    const marker = this.byte(what);
    if (marker === STRING_NULL) return null;
    if (marker !== STRING_PRESENT) {
      throw this.fail(`${what} does not start with a string marker (0x${marker.toString(16)})`);
    }
    const length = this.uleb128(what);
    if (length > MAX_STRING_BYTES)
      throw this.fail(`${what} is longer than ${MAX_STRING_BYTES} bytes`);
    return { start: this.take(length, what), length };
  }

  /** A string; a null string reads as empty. */
  string(what: string): string {
    const bounds = this.stringBytes(what);
    if (bounds === null) return '';
    return utf8.decode(this.bytes.subarray(bounds.start, bounds.start + bounds.length));
  }

  skipString(what: string): void {
    this.stringBytes(what);
  }

  /** A count of `itemBytes`-sized items that must fit in the bytes that are left. */
  count(what: string, itemBytes: number): number {
    const count = this.int32(what);
    if (count < 0 || count * itemBytes > this.remaining) {
      throw this.fail(`${what} (${count}) does not fit in the file`);
    }
    return count;
  }
}

/**
 * Skips one mode's star ratings: an int32 count and that many (mods, rating)
 * pairs. The rating is a double up to version 20250106 and a float after;
 * the type byte of each pair says which, so a file is read correctly even
 * when its version and its pairs disagree.
 */
function skipStarRatings(reader: Reader): void {
  // The smallest pair is 10 bytes (int + float with their type bytes).
  const count = reader.count('the star rating count', 10);
  for (let i = 0; i < count; i++) {
    if (reader.byte('a star rating') !== PAIR_INT) throw reader.fail('A star rating has no mods');
    reader.skip(4, 'a star rating');
    const type = reader.byte('a star rating');
    if (type === PAIR_DOUBLE) reader.skip(8, 'a star rating');
    else if (type === PAIR_FLOAT) reader.skip(4, 'a star rating');
    else throw reader.fail(`A star rating has the unknown type 0x${type.toString(16)}`);
  }
}

/**
 * Reads one entry: the beatmap, `'other'` for another mode, or `'invalidMd5'`
 * for an osu!standard entry whose MD5 cannot be matched to anything.
 */
function readEntry(reader: Reader, version: number): OsuDbBeatmap | 'other' | 'invalidMd5' {
  const small = version < FIRST_FLOAT_DIFFICULTY_VERSION;
  let end: number | null = null;
  if (version < FIRST_UNSIZED_ENTRY_VERSION) {
    const size = reader.count('the entry size', 1);
    end = reader.position + size;
  }

  const artist = reader.string('the artist');
  reader.skipString('the artist in Unicode');
  const title = reader.string('the title');
  reader.skipString('the title in Unicode');
  const creator = reader.string('the creator');
  const difficultyName = reader.string('the difficulty name');
  const audio = reader.string('the audio file name');
  const md5 = reader.string('the MD5').toLowerCase();
  const osuFile = reader.string('the .osu file name');
  reader.skip(1, 'the ranked status');
  const circles = reader.int16('the circle count');
  const sliders = reader.int16('the slider count');
  const spinners = reader.int16('the spinner count');
  reader.skip(8, 'the modification time');
  const difficulty = small
    ? [0, 0, 0, 0].map(() => reader.byte('the difficulty settings'))
    : [0, 0, 0, 0].map(() => shortestFloat32(reader.float32('the difficulty settings')));
  reader.skip(8, 'the slider velocity');
  if (!small) for (let mode = 0; mode < 4; mode++) skipStarRatings(reader);
  reader.skip(4, 'the drain time');
  const totalTimeMs = reader.int32('the total time');
  const previewTime = reader.int32('the preview time');
  const timingPointCount = reader.count('the timing point count', TIMING_POINT_BYTES);
  const redLines: BeatLengthPoint[] = [];
  for (let i = 0; i < timingPointCount; i++) {
    const beatLength = reader.float64('a timing point');
    const time = reader.float64('a timing point');
    if (reader.byte('a timing point') !== 0) redLines.push({ time, beatLength });
  }
  reader.skip(4, 'the difficulty id');
  const beatmapSetId = reader.int32('the beatmap set id');
  // Thread id, four grades, local offset, stack leniency.
  reader.skip(4 + 4 + 2 + 4, 'the grades and offsets');
  const mode = reader.byte('the game mode');
  reader.skipString('the source');
  reader.skipString('the tags');
  reader.skip(2, 'the online offset');
  reader.skipString('the title font');
  // Unplayed, last played, osz2.
  reader.skip(1 + 8 + 1, 'the play state');
  const folder = reader.string('the folder name');
  // Last checked against the server; ignore sounds, ignore skin, disable storyboard,
  // disable video, visual override.
  reader.skip(8 + 5, 'the beatmap settings');
  if (small) reader.skip(2, 'an unknown short');
  // Last modification time, mania scroll speed.
  reader.skip(4 + 1, 'the last fields of the entry');

  if (end !== null && reader.position !== end) {
    throw reader.fail('An entry does not match the size it gives');
  }
  if (mode !== MODE_OSU) return 'other';
  if (!/^[0-9a-f]{32}$/.test(md5)) return 'invalidMd5';
  const [ar, cs, hp, od] = difficulty as [number, number, number, number];
  return {
    folder,
    osuFile,
    md5,
    title,
    artist,
    creator,
    version: difficultyName,
    audio,
    previewTime,
    ar,
    cs,
    hp,
    od,
    totalTimeMs,
    objectCount: circles + sliders + spinners,
    beatmapSetId,
    // The total time is where stable ends the last object.
    bpm: mainBpm(redLines, totalTimeMs),
  };
}

/**
 * Reads an `osu!.db` file. Only osu!standard entries are returned; player
 * names and every field the library does not use are skipped, not kept.
 *
 * Throws `OsuDbFormatError` when the bytes are not a database of a known
 * layout read to their very end. A version newer than
 * {@link LATEST_KNOWN_OSU_DB_VERSION} is read with the latest layout; the
 * caller decides whether to accept it.
 */
export function parseOsuDb(bytes: Uint8Array): OsuDb {
  const reader = new Reader(bytes);
  const version = reader.int32('the version');
  if (version < MIN_VERSION || version > MAX_VERSION) {
    throw reader.fail(`${version} is not an osu!.db version`);
  }
  reader.version = version;
  const folderCount = reader.int32('the folder count');
  if (folderCount < 0 || folderCount > MAX_ENTRY_COUNT) {
    throw reader.fail(`The folder count ${folderCount} is not plausible`);
  }
  // Account unlocked, unlock date.
  reader.skip(1 + 8, 'the account state');
  reader.skipString('the player name');
  const entryCount = reader.int32('the entry count');
  if (entryCount < 0 || entryCount > MAX_ENTRY_COUNT) {
    throw reader.fail(`The entry count ${entryCount} is not plausible`);
  }
  const beatmaps: OsuDbBeatmap[] = [];
  let invalidMd5Count = 0;
  for (let i = 0; i < entryCount; i++) {
    const entry = readEntry(reader, version);
    if (entry === 'invalidMd5') invalidMd5Count++;
    else if (entry !== 'other') beatmaps.push(entry);
  }
  reader.skip(4, 'the user permissions');
  if (reader.remaining !== 0) {
    throw reader.fail(`${reader.remaining} bytes follow the end of the database`);
  }
  return { version, folderCount, entryCount, beatmaps, invalidMd5Count };
}
