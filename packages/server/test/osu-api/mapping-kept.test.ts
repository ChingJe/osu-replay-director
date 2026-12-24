/**
 * The poorest and the oddest answers of the website, mapped: the project's and the export job's
 * check read every one of them back.
 */
import { describe, expect, it } from 'vitest';
import { readKeptWebsite } from '@ord/core';
import type { KeptWebsite, OsuBeatmap, OsuScore, OsuUser } from '@ord/core';
import { mapBeatmap, mapScore, mapUser } from '../../src/osu-api/mapping.ts';

const LONG = `a\0${'b'.repeat(600)}`;
const ODD = 1e300;

const poorScore = () => mapScore({ id: 1, user_id: 2, beatmap_id: 3, accuracy: 0 });
const oddScore = () =>
  mapScore({
    id: 4,
    user_id: 5,
    beatmap_id: 3,
    accuracy: -ODD,
    pp: -1,
    ended_at: '1900-01-01T00:00:00Z',
    user: { username: LONG, avatar_url: LONG },
    beatmap: { id: 3, version: LONG },
    beatmapset: { title: LONG },
    mods: [{ acronym: 'dt', settings: { speed_change: ODD } }],
  });

const poorUser = () => mapUser({ id: 2, username: '' }, 0);
const oddUser = () =>
  mapUser(
    {
      id: 5,
      username: LONG,
      country: { name: '\0' },
      statistics: { pp: ODD, hit_accuracy: ODD, level: { current: 1000, progress: ODD } },
      badges: [{ image_url: 'https://assets.ppy.sh/profile-badges/a.png', description: LONG }],
      monthly_playcounts: Array.from({ length: 1300 }, () => ({ start_date: '2020-01-01' })),
    },
    0,
  );

const beatmaps = (): OsuBeatmap[] => [
  mapBeatmap({ id: 3, version: '' }, { id: 6, title: '', artist: '', creator: '' }),
  mapBeatmap(
    { id: 3, version: LONG },
    { id: 6, title: LONG, artist: LONG, creator: LONG, ranked_date: '1960-01-01T00:00:00Z' },
  ),
];

function keptOf(beatmap: OsuBeatmap, player: OsuUser, scores: OsuScore[]): KeptWebsite {
  return {
    beatmap: { value: beatmap, fetchedAt: 0 },
    player: { value: player, fetchedAt: 0 },
    topPlays: { value: scores, fetchedAt: 0 },
    boards: [{ mods: [], scores, fetchedAt: 0 }],
    avatars: [],
    pictures: [],
  };
}

describe('what the mapping gives', () => {
  // The job's check of the same values is made of the same functions.
  it('is read back as the kept data of a project', () => {
    for (const beatmap of beatmaps()) {
      for (const player of [poorUser(), oddUser()]) {
        const kept = keptOf(beatmap, player, [poorScore(), oddScore()]);
        expect(readKeptWebsite(JSON.parse(JSON.stringify(kept)))).not.toBeNull();
      }
    }
  });

  it('refuses the whole answer where nothing kept could be right', () => {
    const score = (more: object) => () =>
      mapScore({ id: 1, user_id: 2, beatmap_id: 3, accuracy: 0, ...more });
    for (const more of [
      { id: 0 },
      { user_id: -1 },
      { max_combo: ODD },
      { total_score: 2 ** 50 },
      { mods: [{ acronym: '' }] },
      { mods: [{ acronym: 'ABCDE' }] },
      { mods: Array.from({ length: 33 }, () => ({ acronym: 'HD' })) },
      { mods: [{ acronym: 'DT', settings: { name: 'x'.repeat(65) } }] },
    ]) {
      expect(score(more)).toThrow('The osu! website gave an unexpected answer.');
    }
  });
});
