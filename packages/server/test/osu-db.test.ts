import { describe, expect, it } from 'vitest';
import {
  OSU_DB_CURRENT_VERSION,
  OSU_DB_SIZED_VERSION,
  OSU_DB_SMALL_VERSION,
  OSU_DB_VERSIONS,
  osuDbFile,
} from '../../../test-support/osu-db.ts';
import type { OsuDbEntry } from '../../../test-support/osu-db.ts';
import {
  LATEST_KNOWN_OSU_DB_VERSION,
  OsuDbFormatError,
  parseOsuDb,
  shortestFloat32,
} from '../src/installs/stable/osu-db.ts';

const MD5_A = 'a'.repeat(32);
const MD5_B = 'b'.repeat(32);

const ENTRIES: OsuDbEntry[] = [
  {
    artist: 'Artist',
    title: 'Song',
    creator: 'Mapper',
    version: 'Hard',
    audio: 'Audio.MP3',
    md5: MD5_A.toUpperCase(),
    osuFile: 'Artist - Song (Mapper) [Hard].osu',
    folder: '100 Artist - Song',
    objects: [100, 50, 2],
    difficulty: [9, 4, 6, 8],
    totalTimeMs: 120_500,
    previewTime: -1,
    beatmapSetId: 100,
    localOffsetMs: -35,
    onlineOffsetMs: 24,
  },
  // Not osu!standard: skipped.
  { mode: 1, md5: 'c'.repeat(32), folder: '100 Artist - Song', version: 'Taiko' },
  {
    artist: 'アーティスト',
    title: '曲 ♪',
    creator: '',
    version: null,
    audio: null,
    md5: MD5_B,
    osuFile: 'x.osu',
    folder: '200 アーティスト - 曲',
    beatmapSetId: -1,
    starRatings: 0,
    timingPoints: 0,
    tags: null,
  },
];

describe('parseOsuDb', () => {
  it.each(OSU_DB_VERSIONS)('reads the layout of version %i', (version) => {
    const db = parseOsuDb(osuDbFile({ version, entries: ENTRIES }));
    expect(db.version).toBe(version);
    expect(db.folderCount).toBe(2);
    expect(db.entryCount).toBe(3);
    expect(db.invalidMd5Count).toBe(0);
    expect(db.beatmaps).toEqual([
      {
        folder: '100 Artist - Song',
        osuFile: 'Artist - Song (Mapper) [Hard].osu',
        md5: MD5_A,
        title: 'Song',
        artist: 'Artist',
        creator: 'Mapper',
        version: 'Hard',
        audio: 'Audio.MP3',
        previewTime: -1,
        ar: 9,
        cs: 4,
        hp: 6,
        od: 8,
        totalTimeMs: 120_500,
        objectCount: 152,
        beatmapSetId: 100,
        onlineOffsetMs: 24,
        bpm: 120,
      },
      {
        folder: '200 アーティスト - 曲',
        osuFile: 'x.osu',
        md5: MD5_B,
        title: '曲 ♪',
        artist: 'アーティスト',
        creator: '',
        version: '',
        audio: '',
        previewTime: 30_000,
        ar: 9,
        cs: 4,
        hp: 6,
        od: 8,
        totalTimeMs: 90_000,
        objectCount: 16,
        beatmapSetId: -1,
        onlineOffsetMs: 0,
        // No timing point.
        bpm: null,
      },
    ]);
  });

  it.each([20_140_609, 20_191_106])(
    'reads version %i, the first of its layout, with the newer layout',
    (version) => {
      const db = parseOsuDb(osuDbFile({ version, entries: ENTRIES }));
      expect(db.beatmaps.map((b) => b.md5)).toEqual([MD5_A, MD5_B]);
    },
  );

  it('finds the main BPM from the red lines, up to the total time', () => {
    const db = parseOsuDb(
      osuDbFile({
        entries: [
          {
            md5: MD5_A,
            totalTimeMs: 10_000,
            timingPoints: [
              // From time 0 (not 1,000) to 4,000: 4 s of 180 BPM.
              { beatLength: 333.333, time: 1_000, uninherited: true },
              // A green line is not a tempo.
              { beatLength: -50, time: 2_000, uninherited: false },
              // 150 BPM from 4,000 on: 8 s, as lazer counts it up to the next red line.
              { beatLength: 400, time: 4_000, uninherited: true },
              // After the end: no time.
              { beatLength: 250, time: 12_000, uninherited: true },
            ],
          },
        ],
      }),
    );
    expect(db.beatmaps[0]!.bpm).toBe(150);
  });

  it('keeps fractional difficulty settings of the float layout', () => {
    const db = parseOsuDb(
      osuDbFile({ entries: [{ md5: MD5_A, difficulty: [9.3, 4.2, 5.5, 8.7] }] }),
    );
    const beatmap = db.beatmaps[0]!;
    // As the decimals stable shows, not as the nearest doubles of the stored floats.
    expect([beatmap.ar, beatmap.cs, beatmap.hp, beatmap.od]).toEqual([9.3, 4.2, 5.5, 8.7]);
  });

  it('reads a float as the shortest decimal that is the same float', () => {
    for (const value of [0, 1, 9.2, 4.2, 0.1, 5.25, 10, 1 / 3, 123456.7]) {
      const stored = Math.fround(value);
      const read = shortestFloat32(stored);
      expect(Math.fround(read)).toBe(stored);
      expect(String(read).length).toBeLessThanOrEqual(String(value).length);
    }
    expect(shortestFloat32(Math.fround(9.2))).toBe(9.2);
    expect(shortestFloat32(Number.NaN)).toBeNaN();
  });

  it('reads an empty database', () => {
    const db = parseOsuDb(osuDbFile({ playerName: null }));
    expect(db).toEqual({
      version: OSU_DB_CURRENT_VERSION,
      folderCount: 0,
      entryCount: 0,
      beatmaps: [],
      invalidMd5Count: 0,
    });
  });

  it('judges star ratings by their type byte rather than by the version', () => {
    for (const starRatingType of ['double', 'float'] as const) {
      const db = parseOsuDb(osuDbFile({ entries: [{ md5: MD5_A }], starRatingType }));
      expect(db.beatmaps).toHaveLength(1);
    }
  });

  it('counts osu!standard entries whose MD5 is unusable and leaves them out', () => {
    const db = parseOsuDb(
      osuDbFile({ entries: [{ md5: '' }, { md5: null }, { md5: 'xyz' }, { md5: MD5_A }] }),
    );
    expect(db.beatmaps.map((b) => b.md5)).toEqual([MD5_A]);
    expect(db.invalidMd5Count).toBe(3);
  });

  it('reads a version newer than the latest known one with the latest layout', () => {
    const version = LATEST_KNOWN_OSU_DB_VERSION + 10_000;
    const db = parseOsuDb(osuDbFile({ version, entries: [{ md5: MD5_A }] }));
    expect(db.version).toBe(version);
    expect(db.beatmaps).toHaveLength(1);
  });

  it.each(OSU_DB_VERSIONS)('rejects every truncation of a version %i file', (version) => {
    const bytes = osuDbFile({ version, entries: ENTRIES });
    for (let length = 0; length < bytes.length; length++) {
      expect(() => parseOsuDb(bytes.subarray(0, length)), `length ${length}`).toThrow(
        OsuDbFormatError,
      );
    }
  });

  it('rejects bytes after the end', () => {
    const bytes = osuDbFile({ entries: ENTRIES });
    const longer = new Uint8Array(bytes.length + 1);
    longer.set(bytes);
    expect(() => parseOsuDb(longer)).toThrow(/follow the end/);
  });

  it('rejects a star rating pair of an unknown type', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A }], starRatingType: 'float' });
    // The first pair's value type byte follows 0x08 and the int32 mods.
    const pairStart = bytes.findIndex(
      (byte, i) => byte === 0x08 && bytes[i + 5] === 0x0c && bytes[i - 4] === 2,
    );
    expect(pairStart).toBeGreaterThan(0);
    const corrupt = bytes.slice();
    corrupt[pairStart + 5] = 0x0e;
    expect(() => parseOsuDb(corrupt)).toThrow(/unknown type 0xe/);
  });

  it('rejects an entry count far beyond any real database', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A }], entryCount: 2_000_000 });
    expect(() => parseOsuDb(bytes)).toThrow(/not plausible/);
  });

  it('rejects a folder count far beyond any real Songs folder', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A }], folderCount: 2_000_000 });
    expect(() => parseOsuDb(bytes)).toThrow(/folder count 2000000 is not plausible/);
  });

  it('rejects a star rating count that does not fit in the file', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A, starRatingCount: 1_000_000_000 }] });
    expect(() => parseOsuDb(bytes)).toThrow(/star rating count \(1000000000\) does not fit/);
    const negative = osuDbFile({ entries: [{ md5: MD5_A, starRatingCount: -1 }] });
    expect(() => parseOsuDb(negative)).toThrow(/star rating count \(-1\) does not fit/);
  });

  it('rejects more entries than the file holds', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A }], entryCount: 2 });
    expect(() => parseOsuDb(bytes)).toThrow(OsuDbFormatError);
  });

  it('rejects a version that is not a build date, and reports the version it read', () => {
    expect(() => parseOsuDb(osuDbFile({ version: 1 }))).toThrow(/not an osu!.db version/);
    try {
      parseOsuDb(osuDbFile({ version: OSU_DB_SIZED_VERSION, entryCount: 5 }));
      expect.unreachable();
    } catch (error) {
      expect((error as OsuDbFormatError).version).toBe(OSU_DB_SIZED_VERSION);
    }
  });

  it('rejects a sized entry whose size is wrong', () => {
    const bytes = osuDbFile({ version: OSU_DB_SMALL_VERSION, entries: [{ md5: MD5_A }] });
    const corrupt = bytes.slice();
    // The entry size follows the 4-byte entry count; the header is version, folder count,
    // unlocked flag, unlock date and the player name "player" (8 bytes with its marker).
    const sizeOffset = 4 + 4 + 1 + 8 + 8 + 4;
    const view = new DataView(corrupt.buffer);
    view.setInt32(sizeOffset, view.getInt32(sizeOffset, true) - 1, true);
    expect(() => parseOsuDb(corrupt)).toThrow(/size it gives/);
  });

  it('rejects a string without a string marker', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A }] });
    const corrupt = bytes.slice();
    // The player name's marker.
    corrupt[4 + 4 + 1 + 8] = 0x07;
    expect(() => parseOsuDb(corrupt)).toThrow(/string marker/);
  });

  it('rejects a string longer than any real one', () => {
    const bytes = osuDbFile({ entries: [{ md5: MD5_A, tags: 'x'.repeat(70_000) }] });
    expect(() => parseOsuDb(bytes)).toThrow(/longer than/);
  });
});
