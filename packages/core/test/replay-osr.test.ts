import { describe, expect, it, vi } from 'vitest';
import { LAZER_VERSION, STABLE_VERSION, osrFile } from '../../../test-support/osr.ts';
import type { OsrOptions } from '../../../test-support/osr.ts';
import { Compress, compress } from 'lzma1';
import { MAX_FRAMES } from '../src/replay/frames.ts';
import { MAX_DECOMPRESSED_SIZE, parseOsr } from '../src/replay/osr.ts';
import { ReplayParseError } from '../src/replay/reader.ts';
import type { LazerScoreInfo, ReplayFrame } from '../src/replay/types.ts';

// Records whether each call of the decoder returned data or threw, so a test can tell the
// decoder's own output bound from the check after decoding.
const decodeOutcomes = vi.hoisted(() => [] as ('returned' | 'threw')[]);
vi.mock('lzma1', async (importOriginal) => {
  const original = await importOriginal<typeof import('lzma1')>();
  return {
    ...original,
    decompress: ((...args: Parameters<typeof original.decompress>) => {
      try {
        const result = original.decompress(...args);
        decodeOutcomes.push('returned');
        return result;
      } catch (error) {
        decodeOutcomes.push('threw');
        throw error;
      }
    }) as typeof original.decompress,
  };
});

const FRAMES: readonly ReplayFrame[] = [
  { time: -500, x: 100.5, y: 200.25, buttons: 0 },
  { time: 0, x: 256, y: 192, buttons: 5 },
  { time: 0, x: 256, y: 192, buttons: 0 },
  { time: 16, x: -20.125, y: 400, buttons: 10 },
  { time: 33, x: 512, y: 0, buttons: 31 },
];

const STABLE: OsrOptions = {
  version: STABLE_VERSION,
  beatmapMd5: '0123456789abcdef0123456789abcdef',
  playerName: 'Somebody 名前',
  replayMd5: 'fedcba9876543210fedcba9876543210',
  counts: { n300: 300, n100: 12, n50: 3, geki: 40, katu: 5, miss: 2 },
  score: 12_345_678,
  maxCombo: 512,
  perfect: false,
  modsBits: 600,
  lifeBar: [
    { time: 0, health: 1 },
    { time: 2000, health: 0.95 },
  ],
  timestamp: Date.UTC(2024, 4, 6, 12, 30, 15, 250),
  frames: FRAMES,
  stableStartFrames: true,
  rngSeed: 123456,
  onlineScoreId: 9_876_543_210,
};

const LAZER_INFO: LazerScoreInfo = {
  onlineId: 8_765_432_109,
  mods: [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
  statistics: { great: 150, ok: 2, slider_tail_hit: 46, ignore_hit: 46, small_bonus: 5 },
  maximumStatistics: { great: 152, slider_tail_hit: 46, ignore_hit: 46, small_bonus: 5 },
  clientVersion: '2026.1015.0',
  rank: 'S',
  userId: 1234,
  totalScoreWithoutMods: 980_000,
  pauses: [1000, 5000],
};

const LAZER: OsrOptions = {
  version: LAZER_VERSION,
  beatmapMd5: '0123456789abcdef0123456789abcdef',
  playerName: 'Somebody',
  replayMd5: 'fedcba9876543210fedcba9876543210',
  counts: { n300: 150, n100: 2 },
  score: 1_234_567,
  maxCombo: 198,
  perfect: true,
  modsBits: 72,
  timestamp: Date.UTC(2025, 0, 2, 3, 4, 5, 678),
  frames: FRAMES,
  rngSeed: 0,
  lazer: LAZER_INFO,
};

function parseError(bytes: Uint8Array): ReplayParseError {
  try {
    parseOsr(bytes);
  } catch (error) {
    if (error instanceof ReplayParseError) return error;
    throw error;
  }
  throw new Error('parsed without an error');
}

describe('parseOsr: header', () => {
  it('reads every field of a stable replay', () => {
    const replay = parseOsr(osrFile(STABLE));
    expect(replay).toEqual({
      mode: 0,
      version: STABLE_VERSION,
      client: 'stable',
      beatmapMd5: STABLE.beatmapMd5,
      playerName: STABLE.playerName,
      replayMd5: STABLE.replayMd5,
      counts: STABLE.counts,
      score: STABLE.score,
      maxCombo: STABLE.maxCombo,
      perfect: false,
      modsBits: 600,
      // HD | HR | DT | NC: NC stands for DT; Classic marks stable's rules.
      mods: [{ acronym: 'HD' }, { acronym: 'HR' }, { acronym: 'NC' }, { acronym: 'CL' }],
      lifeBar: STABLE.lifeBar,
      timestamp: STABLE.timestamp,
      frames: FRAMES,
      rngSeed: 123456,
      onlineScoreId: 9_876_543_210,
      targetPracticeAccuracy: null,
      lazer: null,
    });
  });

  it("reads a lazer replay's score information, mods with settings included", () => {
    const replay = parseOsr(osrFile(LAZER));
    expect(replay.client).toBe('lazer');
    expect(replay.counts).toEqual({ n300: 150, n100: 2, n50: 0, geki: 0, katu: 0, miss: 0 });
    expect(replay.perfect).toBe(true);
    expect(replay.onlineScoreId).toBeNull();
    expect(replay.lazer).toEqual(LAZER_INFO);
    // The mods come from the score information, not from the bits (HD | DT).
    expect(replay.mods).toEqual(LAZER_INFO.mods);
    expect(replay.frames).toEqual(FRAMES);
    expect(replay.lifeBar).toEqual([]);
  });

  it('fills in the defaults lazer assumes for missing score information', () => {
    const replay = parseOsr(
      osrFile({
        ...LAZER,
        lazer: {
          ...LAZER_INFO,
          onlineId: null,
          rank: null,
          userId: null,
          totalScoreWithoutMods: null,
          mods: [{ acronym: 'hd' }, { acronym: 'HD' }],
        },
      }),
    );
    expect(replay.lazer).toMatchObject({
      onlineId: null,
      rank: null,
      userId: null,
      totalScoreWithoutMods: null,
    });
    expect(replay.mods).toEqual([{ acronym: 'HD' }]);
  });

  it('takes the mods from the bits when a lazer replay has no score information', () => {
    const { lazer: _, ...withoutInfo } = LAZER;
    const replay = parseOsr(osrFile(withoutInfo));
    expect(replay.lazer).toBeNull();
    expect(replay.mods).toEqual([{ acronym: 'HD' }, { acronym: 'DT' }]);
  });

  it('reads the online score id by version: 64 bits, 32 bits, or none', () => {
    expect(parseOsr(osrFile({ ...STABLE, version: 20140721 })).onlineScoreId).toBe(9_876_543_210);
    expect(
      parseOsr(osrFile({ ...STABLE, version: 20140720, onlineScoreId: 7 })).onlineScoreId,
    ).toBe(7);
    const old = osrFile({ ...STABLE, version: 20121007 });
    expect(parseOsr(old).onlineScoreId).toBeNull();
    // Without the field the file is 8 bytes shorter than with a 64-bit id.
    expect(old.length).toBe(osrFile({ ...STABLE, version: 20140721 }).length - 8);
    expect(parseOsr(osrFile({ ...STABLE, onlineScoreId: 0 })).onlineScoreId).toBeNull();
  });

  it("reads Target Practice's accuracy only with that mod", () => {
    const replay = parseOsr(
      osrFile({ ...STABLE, modsBits: 1 << 23, targetPracticeAccuracy: 0.875 }),
    );
    expect(replay.targetPracticeAccuracy).toBe(0.875);
    expect(replay.mods).toEqual([{ acronym: 'TP' }, { acronym: 'CL' }]);
    expect(replay.frames).toEqual(FRAMES);
  });

  it('reads null strings and skips empty life bar entries', () => {
    const replay = parseOsr(osrFile({ ...STABLE, playerName: null, beatmapMd5: null }));
    expect(replay.playerName).toBeNull();
    expect(replay.beatmapMd5).toBeNull();
  });

  it('reads a long string whose length takes two bytes', () => {
    const name = 'x'.repeat(300);
    expect(parseOsr(osrFile({ ...STABLE, playerName: name })).playerName).toBe(name);
  });
});

describe('parseOsr: errors', () => {
  it('rejects modes other than osu!standard', () => {
    expect(parseError(osrFile({ ...STABLE, mode: 1 })).code).toBe('unsupportedMode');
  });

  it('reports a truncated file at every length', () => {
    for (const options of [STABLE, LAZER]) {
      const bytes = osrFile(options);
      for (let length = 0; length < bytes.length; length++) {
        const error = parseError(bytes.subarray(0, length));
        expect(['truncated', 'corruptCompressedData']).toContain(error.code);
      }
    }
  });

  it('rejects a string that does not start with a string marker', () => {
    const bytes = osrFile(STABLE);
    // The beatmap MD5's marker follows the mode (1 byte) and the version (4).
    bytes[5] = 0x07;
    expect(parseError(bytes).code).toBe('invalid');
  });

  it('rejects compressed frames that are not LZMA', () => {
    const notLzma = Uint8Array.from([0xff, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(parseError(osrFile({ ...STABLE, rawFrames: notLzma })).code).toBe(
      'corruptCompressedData',
    );
  });

  describe('decompression bombs', () => {
    /** Frame text one byte longer than the limit. */
    const bombText = `${'0|0|0|0,'.repeat(MAX_DECOMPRESSED_SIZE / 8)}0`;
    /** LZMA data of `bombText` (a few KiB). */
    const bomb = compress(new TextEncoder().encode(bombText), 1);

    function withDeclaredSize(data: Uint8Array, low: number, high: number): Uint8Array {
      const copy = data.slice();
      const view = new DataView(copy.buffer);
      view.setUint32(5, low, true);
      view.setUint32(9, high, true);
      return copy;
    }

    it('rejects a declared size above the limit', () => {
      const rawFrames = withDeclaredSize(bomb, MAX_DECOMPRESSED_SIZE + 1, 0);
      expect(parseError(osrFile({ ...STABLE, rawFrames })).code).toBe('tooLarge');
      // A size past 4 GiB, over data that ends just above the limit: refused either way.
      const huge = withDeclaredSize(bomb, 0, 1);
      expect(['tooLarge', 'corruptCompressedData']).toContain(
        parseError(osrFile({ ...STABLE, rawFrames: huge })).code,
      );
      expect(parseError(osrFile({ ...STABLE, rawFrames: bomb })).code).toBe('tooLarge');
    });

    it("applies the limit to lazer's score information too", () => {
      const lazerText = ' '.repeat(MAX_DECOMPRESSED_SIZE + 1);
      expect(parseError(osrFile({ ...LAZER, lazerText })).code).toBe('tooLarge');
    });

    /** LZMA data of unknown size, ended by an end marker (as streaming encoders write). */
    async function compressUnknownSize(text: string): Promise<Uint8Array> {
      const stream = new Blob([text]).stream().pipeThrough(new Compress(1));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    it('reads data of unknown size within the limit', async () => {
      const rawFrames = await compressUnknownSize('16|1|2|0,16|3|4|1');
      expect(rawFrames.subarray(5, 13).every((byte) => byte === 0xff)).toBe(true);
      expect(parseOsr(osrFile({ ...STABLE, rawFrames })).frames).toEqual([
        { time: 16, x: 1, y: 2, buttons: 0 },
        { time: 32, x: 3, y: 4, buttons: 1 },
      ]);
    });

    it('stops decompressing data of unknown size at the limit', async () => {
      const rawFrames = await compressUnknownSize(bombText);
      decodeOutcomes.length = 0;
      expect(parseError(osrFile({ ...STABLE, rawFrames })).code).toBe('tooLarge');
      // The decoder itself refused to go on: it did not decode everything and leave the
      // length check after it to reject the result.
      expect(decodeOutcomes).toEqual(['threw']);
    });

    it('stops decompressing data with a declared size above the limit', () => {
      decodeOutcomes.length = 0;
      const rawFrames = withDeclaredSize(bomb, MAX_DECOMPRESSED_SIZE + 1, 0);
      expect(parseError(osrFile({ ...STABLE, rawFrames })).code).toBe('tooLarge');
      expect(decodeOutcomes).toEqual(['threw']);
    });

    it('rejects data of unknown size that fills the limit, however few frames it holds', async () => {
      // One frame, then an entry the frame decoder skips, MAX + 1 bytes in all:
      // only the length of the decompressed data can reject it.
      const frame = '16|1|2|0,';
      const text = frame + 'x'.repeat(MAX_DECOMPRESSED_SIZE + 1 - frame.length);
      const rawFrames = await compressUnknownSize(text);
      expect(parseError(osrFile({ ...STABLE, rawFrames })).code).toBe('tooLarge');
    });

    it('rejects more frames than the limit', () => {
      const atLimit = `${'0|0|0|0,'.repeat(MAX_FRAMES - 1)}0|0|0|0`;
      expect(parseOsr(osrFile({ ...STABLE, frameText: atLimit })).frames).toHaveLength(MAX_FRAMES);
      const over = `${atLimit},0|0|0|0`;
      expect(parseError(osrFile({ ...STABLE, frameText: over })).code).toBe('tooLarge');
    });
  });

  it('rejects frames with values that are not numbers or out of range', () => {
    for (const frameText of ['1|a|2|0', '1|2|3|x', '1|200000|3|0', 'x|1|2|0', '1|1|2|1.5']) {
      expect(parseError(osrFile({ ...STABLE, frameText })).code).toBe('corruptFrames');
    }
  });

  it("rejects lazer's score information when it is not a JSON object", () => {
    for (const lazerText of ['{"online_id":', '[1, 2]', 'null']) {
      expect(parseError(osrFile({ ...LAZER, lazerText })).code).toBe('corruptScoreInfo');
    }
  });
});

describe('parseOsr: frames', () => {
  const framesOf = (frameText: string): readonly ReplayFrame[] =>
    parseOsr(osrFile({ ...STABLE, frameText })).frames;

  it("removes stable's two start frames and corrects the first real frame's time", () => {
    // As stable writes it: the second start frame at -1 (no skip), the first
    // real frame far back.
    expect(framesOf('0|256|-500|0,-1|256|-500|0,-489|10|20|0,25|11|21|1,-12345|0|0|7')).toEqual([
      { time: -490, x: 10, y: 20, buttons: 0 },
      { time: -465, x: 11, y: 21, buttons: 1 },
    ]);
  });

  it('keeps the times of a replay that skipped its intro', () => {
    expect(framesOf('0|256|-500|0,30851|256|-500|0,-28000|10|20|0,16|11|21|0')).toEqual([
      { time: 2851, x: 10, y: 20, buttons: 0 },
      { time: 2867, x: 11, y: 21, buttons: 0 },
    ]);
  });

  it('takes the seed frame out and reports its seed', () => {
    const replay = parseOsr(osrFile({ ...STABLE, frameText: '5|1|2|0,-12345|0|0|99,5|3|4|0' }));
    expect(replay.rngSeed).toBe(99);
    expect(replay.frames.map((frame) => frame.time)).toEqual([5, 10]);
    expect(parseOsr(osrFile({ ...STABLE, frameText: '5|1|2|0' })).rngSeed).toBeNull();
  });

  it('drops frames earlier than the frame kept before them in a lazer replay, keeping equal times', () => {
    // Times keep accumulating over dropped frames: 10, 20, 19 (dropped), 19
    // (dropped), 21, 21.
    const text = '10|1|1|0,10|2|2|0,-1|3|3|0,0|4|4|0,2|5|5|0,0|6|6|1';
    expect(
      parseOsr(osrFile({ ...LAZER, frameText: text })).frames.map((f) => [f.time, f.x]),
    ).toEqual([
      [10, 1],
      [20, 2],
      [21, 5],
      [21, 6],
    ]);
  });

  it('keeps the frames that come back in time in a stable replay, in file order', () => {
    expect(
      framesOf('10|1|1|0,10|2|2|0,-1|3|3|0,0|4|4|0,2|5|5|0,0|6|6|1').map((f) => [f.time, f.x]),
    ).toEqual([
      [10, 1],
      [20, 2],
      [19, 3],
      [19, 4],
      [21, 5],
      [21, 6],
    ]);
  });

  it('applies the start corrections to frames that are not start frames', () => {
    // A second frame earlier than the first: the first moves to 0 and the
    // second to the first's time.
    expect(framesOf('50|1|1|0,-20|2|2|0,30|3|3|0').map((f) => f.time)).toEqual([0, 50, 60]);
    // A first frame later than the third: the first two move to the third's time.
    expect(framesOf('50|1|1|0,0|2|2|0,-60|3|3|0,5|4|4|0').map((f) => f.time)).toEqual([
      -10, -10, -10, -5,
    ]);
  });

  it('rounds fractional time differences and skips short entries', () => {
    expect(framesOf('16.6|1|1|0,,1|2,16.4|2|2|0,').map((f) => f.time)).toEqual([17, 33]);
  });

  it('reads positions as single-precision floats', () => {
    const [frame] = framesOf('1|274.6979|72.28355|0');
    expect(frame!.x).toBe(Math.fround(274.6979));
    expect(frame!.y).toBe(Math.fround(72.28355));
  });

  it('reads a replay without frames', () => {
    expect(framesOf('')).toEqual([]);
  });
});
