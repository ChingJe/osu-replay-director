/**
 * Writes synthetic `osu!.db` files (osu! stable's beatmap database) in the
 * layouts of the ppy/osu GitHub wiki's "Legacy database file structure", for
 * the parser's tests and for fake stable installations.
 */

/** A version before 20140609: byte difficulty settings, no star ratings, sized entries. */
export const OSU_DB_SMALL_VERSION = 20_131_111;
/** The last version with sized entries (and double star ratings). */
export const OSU_DB_SIZED_VERSION = 20_191_105;
/** The last version with double star ratings. */
const OSU_DB_DOUBLE_STARS_VERSION = 20_250_106;
/** A version with float star ratings and no entry sizes. */
export const OSU_DB_CURRENT_VERSION = 20_260_924;

/** Every layout the parser supports, one version each. */
export const OSU_DB_VERSIONS = [
  OSU_DB_SMALL_VERSION,
  OSU_DB_SIZED_VERSION,
  OSU_DB_DOUBLE_STARS_VERSION,
  OSU_DB_CURRENT_VERSION,
] as const;

/** One entry; strings may be null (written as a null string). */
export interface OsuDbEntry {
  /** Default: `'Artist'`. */
  readonly artist?: string | null;
  /** Default: `'Title'`. */
  readonly title?: string | null;
  /** Default: `'Mapper'`. */
  readonly creator?: string | null;
  /** The difficulty name. Default: `'Normal'`. */
  readonly version?: string | null;
  /** Default: `'audio.mp3'`. */
  readonly audio?: string | null;
  /** Default: 32 zeros. */
  readonly md5?: string | null;
  /** Default: `'<artist> - <title> (<creator>) [<version>].osu'`. */
  readonly osuFile?: string | null;
  /** Default: `'1 Artist - Title'`. */
  readonly folder?: string | null;
  /** Default: 0 (osu!standard). */
  readonly mode?: number;
  /** Circles, sliders, spinners. Default: 10, 5, 1. */
  readonly objects?: readonly [number, number, number];
  /** AR, CS, HP, OD (bytes before 20140609, so whole numbers there). Default: 9, 4, 6, 8. */
  readonly difficulty?: readonly [number, number, number, number];
  /** Default: 90000. */
  readonly totalTimeMs?: number;
  /** Default: 30000. */
  readonly previewTime?: number;
  /** Default: 1. */
  readonly beatmapSetId?: number;
  /** What the player set for the beatmap, in milliseconds. Default: 0. */
  readonly localOffsetMs?: number;
  /** What the osu! website set, in milliseconds. Default: 0. */
  readonly onlineOffsetMs?: number;
  /** Star ratings written per mode (osu!, taiko, catch, mania). Default: 2 each. */
  readonly starRatings?: number;
  /** The star rating count written before them, when it should lie. Default: `starRatings`. */
  readonly starRatingCount?: number;
  /**
   * The timing points, or how many: that many red lines of 500 ms (120 BPM) a second apart.
   * Default: 3.
   */
  readonly timingPoints?:
    number | readonly { beatLength: number; time: number; uninherited: boolean }[];
  /** Default: `'tag1 tag2'`. */
  readonly tags?: string | null;
}

export interface OsuDbOptions {
  /** Default: {@link OSU_DB_CURRENT_VERSION}. */
  readonly version?: number;
  /** Default: the number of distinct folders. */
  readonly folderCount?: number;
  /** Default: `'player'`. */
  readonly playerName?: string | null;
  readonly entries?: readonly OsuDbEntry[];
  /**
   * The type of the star rating values: `'double'` (0x0d) up to version
   * 20250106, `'float'` (0x0c) after. Default: as the version says.
   */
  readonly starRatingType?: 'double' | 'float';
  /** Overrides the entry count in the header. */
  readonly entryCount?: number;
}

class Writer {
  private readonly chunks: number[] = [];

  get length(): number {
    return this.chunks.length;
  }

  bytes(values: Iterable<number>): void {
    for (const value of values) this.chunks.push(value & 0xff);
  }

  private view(size: number, set: (view: DataView) => void): void {
    const view = new DataView(new ArrayBuffer(size));
    set(view);
    this.bytes(new Uint8Array(view.buffer));
  }

  byte(value: number): void {
    this.bytes([value]);
  }

  int16(value: number): void {
    this.view(2, (view) => view.setInt16(0, value, true));
  }

  int32(value: number): void {
    this.view(4, (view) => view.setInt32(0, value, true));
  }

  int64(value: bigint): void {
    this.view(8, (view) => view.setBigInt64(0, value, true));
  }

  float32(value: number): void {
    this.view(4, (view) => view.setFloat32(0, value, true));
  }

  float64(value: number): void {
    this.view(8, (view) => view.setFloat64(0, value, true));
  }

  string(value: string | null): void {
    if (value === null) {
      this.byte(0x00);
      return;
    }
    const encoded = new TextEncoder().encode(value);
    this.byte(0x0b);
    let length = encoded.length;
    do {
      const low = length & 0x7f;
      length >>>= 7;
      this.byte(length === 0 ? low : low | 0x80);
    } while (length !== 0);
    this.bytes(encoded);
  }

  toBytes(): Uint8Array {
    return Uint8Array.from(this.chunks);
  }
}

function writeEntry(
  writer: Writer,
  entry: OsuDbEntry,
  version: number,
  doubleStars: boolean,
): void {
  const small = version < 20_140_609;
  const artist = entry.artist === undefined ? 'Artist' : entry.artist;
  const title = entry.title === undefined ? 'Title' : entry.title;
  const creator = entry.creator === undefined ? 'Mapper' : entry.creator;
  const difficultyName = entry.version === undefined ? 'Normal' : entry.version;
  const osuFile =
    entry.osuFile === undefined
      ? `${artist} - ${title} (${creator}) [${difficultyName}].osu`
      : entry.osuFile;
  const [circles, sliders, spinners] = entry.objects ?? [10, 5, 1];

  writer.string(artist);
  writer.string(artist);
  writer.string(title);
  writer.string(title);
  writer.string(creator);
  writer.string(difficultyName);
  writer.string(entry.audio === undefined ? 'audio.mp3' : entry.audio);
  writer.string(entry.md5 === undefined ? '0'.repeat(32) : entry.md5);
  writer.string(osuFile);
  writer.byte(4); // ranked status
  writer.int16(circles);
  writer.int16(sliders);
  writer.int16(spinners);
  writer.int64(638_000_000_000_000_000n); // modification time
  for (const value of entry.difficulty ?? [9, 4, 6, 8]) {
    if (small) writer.byte(value);
    else writer.float32(value);
  }
  writer.float64(1.4); // slider velocity
  if (!small) {
    for (let mode = 0; mode < 4; mode++) {
      const count = entry.starRatings ?? 2;
      writer.int32(entry.starRatingCount ?? count);
      for (let i = 0; i < count; i++) {
        writer.byte(0x08);
        writer.int32(i * 64);
        if (doubleStars) {
          writer.byte(0x0d);
          writer.float64(5.25 + i);
        } else {
          writer.byte(0x0c);
          writer.float32(5.25 + i);
        }
      }
    }
  }
  writer.int32(80); // drain time
  writer.int32(entry.totalTimeMs ?? 90_000);
  writer.int32(entry.previewTime ?? 30_000);
  const given = entry.timingPoints ?? 3;
  const timingPoints =
    typeof given === 'number'
      ? Array.from({ length: given }, (_, i) => ({
          beatLength: 500,
          time: i * 1000,
          uninherited: true,
        }))
      : given;
  writer.int32(timingPoints.length);
  for (const point of timingPoints) {
    writer.float64(point.beatLength);
    writer.float64(point.time);
    writer.byte(point.uninherited ? 1 : 0);
  }
  writer.int32(1000); // difficulty id
  writer.int32(entry.beatmapSetId ?? 1);
  writer.int32(0); // thread id
  writer.bytes([9, 9, 9, 9]); // grades
  writer.int16(entry.localOffsetMs ?? 0);
  writer.float32(0.7); // stack leniency
  writer.byte(entry.mode ?? 0);
  writer.string('Source');
  writer.string(entry.tags === undefined ? 'tag1 tag2' : entry.tags);
  writer.int16(entry.onlineOffsetMs ?? 0);
  writer.string(null); // title font
  writer.byte(1); // unplayed
  writer.int64(0n); // last played
  writer.byte(0); // osz2
  writer.string(entry.folder === undefined ? '1 Artist - Title' : entry.folder);
  writer.int64(0n); // last checked
  writer.bytes([0, 0, 0, 0, 0]); // ignore sounds, skin; disable storyboard, video; visual override
  if (small) writer.int16(0);
  writer.int32(0); // last modification time
  writer.byte(0); // mania scroll speed
}

/** An `osu!.db` with `options.entries`, in the layout of `options.version`. */
export function osuDbFile(options: OsuDbOptions = {}): Uint8Array {
  const version = options.version ?? OSU_DB_CURRENT_VERSION;
  const entries = options.entries ?? [];
  const doubleStars =
    (options.starRatingType ?? (version < 20_250_107 ? 'double' : 'float')) === 'double';
  const writer = new Writer();
  writer.int32(version);
  writer.int32(options.folderCount ?? new Set(entries.map((entry) => entry.folder)).size);
  writer.byte(1); // account unlocked
  writer.int64(0n); // unlock date
  writer.string(options.playerName === undefined ? 'player' : options.playerName);
  writer.int32(options.entryCount ?? entries.length);
  for (const entry of entries) {
    if (version < 20_191_106) {
      const body = new Writer();
      writeEntry(body, entry, version, doubleStars);
      writer.int32(body.length);
      writer.bytes(body.toBytes());
    } else {
      writeEntry(writer, entry, version, doubleStars);
    }
  }
  writer.int32(0); // user permissions
  return writer.toBytes();
}
