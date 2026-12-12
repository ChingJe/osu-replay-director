import { describe, expect, it, vi } from 'vitest';
import { LAZER_VERSION, STABLE_VERSION, osrFile } from '../../../test-support/osr.ts';
import type { OsrOptions } from '../../../test-support/osr.ts';
import { parseOsr, readOsrHeader } from '../src/replay/osr.ts';
import { ReplayParseError } from '../src/replay/reader.ts';
import type { LazerScoreInfo, ReplayFrame } from '../src/replay/types.ts';

// Counts the decompressions, to show which blocks a read decompresses.
const decompressions = vi.hoisted(() => ({ count: 0 }));
vi.mock('lzma1', async (importOriginal) => {
  const original = await importOriginal<typeof import('lzma1')>();
  return {
    ...original,
    decompress: ((...args: Parameters<typeof original.decompress>) => {
      decompressions.count++;
      return original.decompress(...args);
    }) as typeof original.decompress,
  };
});

const FRAMES: readonly ReplayFrame[] = [
  { time: 0, x: 256, y: 192, buttons: 5 },
  { time: 16, x: 100, y: 200, buttons: 0 },
  { time: 33, x: 512, y: 0, buttons: 10 },
];

const STABLE: OsrOptions = {
  version: STABLE_VERSION,
  beatmapMd5: '0123456789abcdef0123456789abcdef',
  playerName: 'Somebody',
  replayMd5: 'fedcba9876543210fedcba9876543210',
  counts: { n300: 300, n100: 12, n50: 3, geki: 40, katu: 5, miss: 2 },
  score: 12_345_678,
  maxCombo: 512,
  modsBits: 600,
  lifeBar: [
    { time: 0, health: 1 },
    { time: 2000, health: 0 },
  ],
  timestamp: Date.UTC(2024, 4, 6, 12, 30, 15, 250),
  frames: FRAMES,
  rngSeed: 123456,
  onlineScoreId: 9_876_543_210,
};

const LAZER_INFO: LazerScoreInfo = {
  onlineId: 8_765_432_109,
  mods: [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
  statistics: { great: 150, ok: 2 },
  maximumStatistics: { great: 152 },
  clientVersion: '2026.1015.0',
  rank: 'F',
  userId: 1234,
  totalScoreWithoutMods: 980_000,
  pauses: [1000],
};

const LAZER: OsrOptions = {
  version: LAZER_VERSION,
  beatmapMd5: '0123456789abcdef0123456789abcdef',
  counts: { n300: 150, n100: 2 },
  modsBits: 72,
  timestamp: Date.UTC(2025, 0, 2, 3, 4, 5, 678),
  frames: FRAMES,
  lazer: LAZER_INFO,
};

const { lazer: _info, ...LAZER_WITHOUT_INFO } = LAZER;

/** Replays of every shape the layout has. */
const FILES: Record<string, OsrOptions> = {
  stable: STABLE,
  'stable without frames': { ...STABLE, frames: [], rngSeed: null },
  'stable before the score id': { ...STABLE, version: 20_121_007 },
  'stable with a 32-bit score id': { ...STABLE, version: 20_140_720, onlineScoreId: 7 },
  'stable target practice': { ...STABLE, modsBits: 1 << 23, targetPracticeAccuracy: 0.875 },
  'stable without a name': { ...STABLE, playerName: null, beatmapMd5: null },
  lazer: LAZER,
  'lazer without score information': LAZER_WITHOUT_INFO,
  'lazer target practice': { ...LAZER, modsBits: 1 << 23, targetPracticeAccuracy: 0.5 },
};

function errorOf(read: () => unknown): ReplayParseError {
  try {
    read();
  } catch (error) {
    if (error instanceof ReplayParseError) return error;
    throw error;
  }
  throw new Error('read without an error');
}

describe('readOsrHeader', () => {
  for (const [name, options] of Object.entries(FILES)) {
    it(`gives the values of parseOsr without its frames: ${name}`, () => {
      const bytes = osrFile(options);
      const { frames: _frames, rngSeed: _rngSeed, ...expected } = parseOsr(bytes);
      const header = readOsrHeader(bytes);
      expect(header).toEqual(expected);
      expect(header).not.toHaveProperty('frames');
      expect(header).not.toHaveProperty('rngSeed');
    });
  }

  it('fails where parseOsr does when the file ends early, at every length', () => {
    for (const options of Object.values(FILES)) {
      const bytes = osrFile(options);
      for (let length = 0; length < bytes.length; length++) {
        const cut = bytes.subarray(0, length);
        const full = errorOf(() => parseOsr(cut));
        if (full.code === 'truncated') {
          expect(errorOf(() => readOsrHeader(cut)).code).toBe('truncated');
        }
      }
    }
  });

  it('rejects other game modes like parseOsr', () => {
    const bytes = osrFile({ ...STABLE, mode: 1 });
    expect(errorOf(() => readOsrHeader(bytes)).code).toBe('unsupportedMode');
  });

  it('does not decompress the frames: damaged frames leave a valid header readable', () => {
    const notLzma = Uint8Array.from([0xff, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const options of [STABLE, LAZER]) {
      const bytes = osrFile({ ...options, rawFrames: notLzma });
      expect(errorOf(() => parseOsr(bytes)).code).toBe('corruptCompressedData');
      const before = decompressions.count;
      const header = readOsrHeader(bytes);
      // Lazer's score information is the only block it decompresses.
      expect(decompressions.count - before).toBe(options.lazer ? 1 : 0);
      expect(header.beatmapMd5).toBe(options.beatmapMd5);
      expect(header.lazer).toEqual(options.lazer ?? null);
    }
  });

  it('skips frames that decode to nothing valid, even ones parseOsr rejects', () => {
    const bytes = osrFile({ ...STABLE, frameText: '1|a|2|0' });
    expect(errorOf(() => parseOsr(bytes)).code).toBe('corruptFrames');
    expect(readOsrHeader(bytes).counts).toEqual(STABLE.counts);
  });

  it("still rejects damaged score information, which a lazer replay's header needs", () => {
    const bytes = osrFile({ ...LAZER, lazerText: '{"online_id":' });
    expect(errorOf(() => readOsrHeader(bytes)).code).toBe('corruptScoreInfo');
  });
});
