import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { checkOsuUser, parseBeatmap, parseOsr } from '@ord/core';
import { useGeneratedSamples } from '../../../test-support/practice-samples.ts';
import { playReplay } from '../../../test-support/replay-verification.ts';

const samples = useGeneratedSamples();

const HEADERS = [
  {
    name: 'Player - Sample March [Hard].osr',
    mods: ['CL'],
    counts: { n300: 66, n100: 2, n50: 0, miss: 0 },
    maxCombo: 85,
    score: 151_100,
  },
  {
    name: 'Player - Sample Waltz [Normal].osr',
    mods: ['CL'],
    counts: { n300: 56, n100: 2, n50: 0, miss: 2 },
    maxCombo: 40,
    score: 56_228,
  },
];

function beatmaps(): Map<string, string> {
  const songs = path.join(samples(), 'songs');
  const found = new Map<string, string>();
  for (const set of readdirSync(songs)) {
    for (const name of readdirSync(path.join(songs, set))) {
      if (!name.endsWith('.osu')) continue;
      const text = readFileSync(path.join(songs, set, name), 'utf8');
      found.set(createHash('md5').update(text).digest('hex'), text);
    }
  }
  return found;
}

test('each sample replay plays to the counts, combo and score of its header', () => {
  const maps = beatmaps();
  const folder = path.join(samples(), 'replays');
  const names = readdirSync(folder).sort();
  const headers: unknown[] = [];
  for (const name of names) {
    const replay = parseOsr(new Uint8Array(readFileSync(path.join(folder, name))));
    expect(replay.playerName).toBe('Player');
    expect(replay.onlineScoreId, name).toBeGreaterThanOrEqual(9_000_000_000_000);
    const text = maps.get(replay.beatmapMd5 ?? '');
    expect(text, name).toBeDefined();
    const played = playReplay(replay, text!);
    expect(played.failed, name).toBe(false);
    expect(played.got, name).toEqual({
      n300: replay.counts.n300,
      n100: replay.counts.n100,
      n50: replay.counts.n50,
      miss: replay.counts.miss,
      maxCombo: replay.maxCombo,
      score: replay.score,
    });
    const { n300, n100, n50, miss } = replay.counts;
    headers.push({
      name,
      mods: replay.mods.map((mod) => mod.acronym),
      counts: { n300, n100, n50, miss },
      maxCombo: replay.maxCombo,
      score: replay.score,
    });
  }
  expect(headers).toEqual(HEADERS);
});

test('the sample beatmaps and player use made-up ids', () => {
  for (const text of beatmaps().values()) {
    const beatmap = parseBeatmap(text, 'stable');
    expect(beatmap.metadata.beatmapId).toBeGreaterThanOrEqual(4_200_000_000);
    expect(beatmap.metadata.beatmapSetId).toBeGreaterThanOrEqual(4_200_000_000);
  }
  const user: unknown = JSON.parse(
    readFileSync(path.join(samples(), 'player', 'player.json'), 'utf8'),
  );
  checkOsuUser(user, 'user');
  expect((user as { userId: number }).userId).toBeGreaterThanOrEqual(4_200_000_000);
  expect((user as { username: string }).username).toBe('Sample Player');
});
