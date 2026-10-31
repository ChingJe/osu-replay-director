// Made-up library data for the library model's tests: sets, difficulties and replays with
// every required field filled in, overridable per test.
import type { BeatmapSetInfo, DifficultyInfo, ReplayInfo } from '@ord/core';

/** 32 lower-case hex digits made from `seed`, like an MD5 (four FNV-1a hashes, not a digest). */
export function md5(seed: number | string): string {
  const text = String(seed);
  let hex = '';
  for (let salt = 0; salt < 4; salt++) {
    let hash = 0x811c9dc5 ^ salt;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    hex += (hash >>> 0).toString(16).padStart(8, '0');
  }
  return hex;
}

export function difficulty(overrides: Partial<DifficultyInfo> = {}): DifficultyInfo {
  return {
    filename: 'map.osu',
    version: 'Normal',
    title: 'Song',
    artist: 'Artist',
    creator: 'Mapper',
    cs: 4,
    ar: 8,
    od: 7,
    hp: 5,
    lengthMs: 120_000,
    objectCount: 500,
    audio: 'audio.mp3',
    previewTime: -1,
    background: null,
    md5: md5(overrides.version ?? 'Normal'),
    starRating: 4,
    bpm: 180,
    ...overrides,
  };
}

export function beatmapSet(
  overrides: Partial<BeatmapSetInfo> = {},
  difficulties: readonly Partial<DifficultyInfo>[] = [{}],
): BeatmapSetInfo {
  const title = overrides.title ?? 'Song';
  const artist = overrides.artist ?? 'Artist';
  return {
    id: 'imported:1',
    title,
    artist,
    creator: 'Mapper',
    difficulties: difficulties.map((fields) => difficulty({ title, artist, ...fields })),
    dateAdded: null,
    ...overrides,
  };
}

export function replay(overrides: Partial<ReplayInfo> = {}): ReplayInfo {
  return {
    id: 'imported:r1',
    fileName: 'play.osr',
    beatmapMd5: md5('Normal'),
    playerName: 'Player',
    client: 'stable',
    version: 20_260_412,
    mods: [{ acronym: 'CL' }],
    timestamp: Date.UTC(2026, 9, 1),
    counts: { n300: 480, n100: 15, n50: 5, geki: 0, katu: 0, miss: 0 },
    score: 1_000_000,
    maxCombo: 700,
    perfect: false,
    ...overrides,
  };
}
