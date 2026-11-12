import { describe, expect, it } from 'vitest';
import type { ReplayInfo } from '../src/api-library.ts';
import { playFileNameValues } from '../src/export/play-file-name.ts';

const DIFFICULTY = { artist: 'Artist', title: 'Title', version: 'Insane' };

/** A replay of 1144 300s, 36 100s and 3 misses: 97.7176…% accuracy. */
function replay(client: 'stable' | 'lazer', accuracy?: number): ReplayInfo {
  return {
    id: 'imported:abc',
    fileName: 'x.osr',
    beatmapMd5: null,
    playerName: 'Player',
    client,
    version: client === 'stable' ? 20_240_101 : 30_000_000,
    mods: [],
    timestamp: Date.UTC(2026, 0, 2, 12),
    counts: { n300: 1144, n100: 36, n50: 0, geki: 0, katu: 0, miss: 3 },
    score: 1,
    maxCombo: 1,
    perfect: false,
    ...(accuracy === undefined ? {} : { accuracy }),
  };
}

describe('the accuracy in a file name', () => {
  it('follows the client of the replay: stable rounds, lazer rounds down', () => {
    expect(playFileNameValues(DIFFICULTY, { replay: replay('stable') }).acc).toBe('97.72');
    expect(playFileNameValues(DIFFICULTY, { replay: replay('lazer') }).acc).toBe('97.71');
  });

  it('takes the accuracy a lazer replay carries, as lazer shows it', () => {
    expect(playFileNameValues(DIFFICULTY, { replay: replay('lazer', 0.99999) }).acc).toBe('99.99');
  });

  it('is 100.00 for Auto', () => {
    expect(playFileNameValues(DIFFICULTY, { autoMods: [], now: 0 }).acc).toBe('100.00');
  });
});
