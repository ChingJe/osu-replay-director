/**
 * The mods of website scores are drawn in the game's order (Hidden before Hard Rock) whatever
 * order they were stored in: a project or job saved by an earlier version keeps the order the
 * website listed them in.
 */
import { describe, expect, it } from 'vitest';
import type { Item } from '../src/index.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { liveLeaderboard } from '../src/widgets/leaderboard.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { score, sources } from './leaderboard-fixtures.ts';

describe('stored website scores with their mods in the website order', () => {
  it('are drawn by the leaderboard with Hidden before Hard Rock', () => {
    const stored = {
      ...score('Alpha', 100, 900_000),
      mods: [{ acronym: 'HR' }, { acronym: 'HD' }],
    };
    const board = sources({ leaderboard: { scores: [stored], order: 'pp' } });
    const live = {
      score: 1,
      accuracy: 1,
      combo: 1,
      maxCombo: 1,
      misses: 0,
      health: 1,
      grade: 'S' as const,
    };
    const { rows } = liveLeaderboard(board.leaderboard!, board, live, 0, 'S');
    expect(rows.find((row) => row.username === 'Alpha')!.mods).toEqual(['HD', 'HR']);
  });

  it('are drawn by the best scores with Hidden before Hard Rock', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const [first, ...rest] = data.online!.topPlays;
    const stored = {
      ...data,
      online: {
        ...data.online!,
        topPlays: [{ ...first!, mods: [{ acronym: 'HR' }, { acronym: 'HD' }] }, ...rest],
      },
    };
    const values = sceneValues(stored);
    const rows = values.get('online.topPlays') as Item[];
    const mods = values.get('online.topPlays.mods') as Item[];
    const written = mods.slice(rows[0]!.modStart as number, rows[0]!.modEnd as number);
    expect(written.map((mod) => mod.acronym)).toEqual(['HD', 'HR']);
  });
});
