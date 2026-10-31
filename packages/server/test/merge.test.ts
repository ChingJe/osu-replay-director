import type { BeatmapSetInfo, DifficultyInfo, ReplayInfo } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { mergeBeatmapSets, mergeReplays } from '../src/installs/merge.ts';

function difficulty(md5: string): DifficultyInfo {
  return {
    filename: `${md5}.osu`,
    version: md5,
    title: 'T',
    artist: 'A',
    creator: 'C',
    cs: 4,
    ar: 9,
    od: 8,
    hp: 5,
    lengthMs: 1000,
    objectCount: 10,
    audio: null,
    previewTime: -1,
    background: null,
    md5: md5.padEnd(32, '0'),
    starRating: null,
    bpm: null,
  };
}

function set(id: string, ...md5s: string[]): BeatmapSetInfo {
  return {
    id,
    title: id,
    artist: 'A',
    creator: 'C',
    difficulties: md5s.map(difficulty),
    dateAdded: null,
  };
}

function replay(id: string, timestamp: number): ReplayInfo {
  return {
    id,
    fileName: 'x.osr',
    beatmapMd5: null,
    playerName: 'p',
    client: 'stable',
    version: 20260101,
    mods: [],
    timestamp,
    counts: { n300: 1, n100: 0, n50: 0, miss: 0, geki: 0, katu: 0 },
    score: 1,
    maxCombo: 1,
    perfect: true,
  };
}

describe('mergeBeatmapSets', () => {
  it('lists sets with the same MD5s once, under the first source, with the others in alsoIn', () => {
    const merged = mergeBeatmapSets([
      [set('imported:x', 'a', 'b')],
      [set('stable:x', 'b', 'a'), set('stable:y', 'c')],
      [set('lazer:1', 'a', 'b'), set('lazer:2', 'c'), set('lazer:3', 'c', 'd')],
    ]);
    expect(merged.map((entry) => [entry.id, entry.alsoIn])).toEqual([
      ['imported:x', ['stable:x', 'lazer:1']],
      ['stable:y', ['lazer:2']],
      // Other MD5s (an updated version of the set) are listed on their own.
      ['lazer:3', undefined],
    ]);
  });

  it('never merges two folders of one source, but pairs each with another source', () => {
    const merged = mergeBeatmapSets([
      [set('stable:x', 'a'), set('stable:x copy', 'a')],
      [set('lazer:1', 'a'), set('lazer:2', 'a'), set('lazer:3', 'a')],
    ]);
    expect(merged.map((entry) => [entry.id, entry.alsoIn])).toEqual([
      ['stable:x', ['lazer:1']],
      ['stable:x copy', ['lazer:2']],
      ['lazer:3', undefined],
    ]);
  });

  it('never changes the items it was given', () => {
    const first = set('stable:x', 'a');
    const second = set('lazer:1', 'a');
    mergeBeatmapSets([[first], [second]]);
    mergeBeatmapSets([[first], [second]]);
    expect(first).not.toHaveProperty('alsoIn');
    expect(second).not.toHaveProperty('alsoIn');
  });
});

describe('mergeReplays', () => {
  it('lists a replay in several sources once, newest first', () => {
    const id = 'f'.repeat(32);
    const merged = mergeReplays([
      [replay(`imported:${'a'.repeat(32)}`, 1)],
      [replay(`stable:${id}`, 5)],
      [replay(`lazer:${id}`, 5), replay(`lazer:${'b'.repeat(32)}`, 9)],
    ]);
    expect(merged.map((entry) => [entry.id, entry.alsoIn])).toEqual([
      [`lazer:${'b'.repeat(32)}`, undefined],
      [`stable:${id}`, [`lazer:${id}`]],
      [`imported:${'a'.repeat(32)}`, undefined],
    ]);
  });
});
