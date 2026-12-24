/**
 * A project stored before the rows of a leaderboard and the best scores of a card had one set of
 * values: what was typed for a row of the website's lies in `edits`, and a row the user added has
 * the values it was given, and those typed for it since, written into `added` itself. Such a
 * project opens as it is, and what the styles read of it (the rows of the board, the list of best
 * scores) is what it was. The hashes below are of what the styles read of the stored shapes; when
 * a row gains a value that the styles here read, record them again from the hashes this file
 * reports.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { sceneDataForCard } from '../src/scenes/player-values.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { liveLeaderboard } from '../src/widgets/leaderboard.ts';
import type { LeaderboardSource } from '../src/widgets/widget-data.ts';
import { sampleScore, sampleSceneData } from '../../../test-support/scene-data.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { problemOf } from './edit-ops-fixtures.ts';
import { SCORES, sources } from './leaderboard-fixtures.ts';

const PICTURE = { sha256: 'b'.repeat(64), type: 'png' as const, name: 'me.png' };

/** The rows of a leaderboard and the best scores of a card, in the shape that was stored. */
const STORED = {
  rows: {
    edits: {
      's:900000': { name: 'Anon', pp: 75, accuracy: 0.5, combo: 7, mods: 'HDDT', score: 123 },
      's:800000': { shown: false },
      's:700000': { avatar: { asset: PICTURE, frame: { x: 0.5, y: 0, scale: 2 } } },
      'a:off': { shown: false },
    },
    added: [
      // The values typed for an added row were written into the row.
      { id: 'mine', name: 'Made up', score: 860_000, accuracy: 0.93, combo: 5, mods: 'HD', pp: 90 },
      { id: 'none', name: 'No pp', score: 1, accuracy: 1, combo: 0, mods: '', pp: null },
      { id: 'off', name: 'Left off', score: 2, accuracy: 0.7, combo: 1, mods: 'DT', pp: 500 },
      {
        id: 'face',
        name: 'Pictured',
        score: 600_000,
        accuracy: 0.85,
        combo: 9,
        mods: '',
        pp: 20,
        avatar: { asset: PICTURE, frame: { x: 0, y: 0, scale: 1 } },
      },
    ],
  },
  topPlays: {
    edits: {
      's:1400': { title: 'Typed', mods: 'HR', accuracy: 0.9, pp: 250 },
      's:1300': { shown: false },
      'a:off': { shown: false },
    },
    added: [
      { id: 'mine', title: 'Made up [Insane]', mods: 'HDDT', accuracy: 0.97, pp: 321.5 },
      { id: 'low', title: 'Low', mods: '', accuracy: 0.72, pp: 10 },
      { id: 'off', title: 'Left off', mods: '', accuracy: 1, pp: 900 },
    ],
  },
};

function storedTimeline(): EditTimeline {
  return timeline({
    video: [
      videoTrack('cards', [scene('results', 0, 4000, { scene: 'results' })]),
      videoTrack('boards', [element('board', 'leaderboard', 0, 4000)]),
    ],
  });
}

const LIVE = {
  score: 850_000,
  accuracy: 0.98,
  combo: 10,
  maxCombo: 10,
  misses: 1,
  health: 1,
  grade: 'A' as const,
};

/** A SHA-256 of what a style reads, as plain data. */
function hashOf(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** What a leaderboard's style reads of the stored rows: the rows at a few values of the play. */
function boardFrames(order: 'pp' | 'score'): unknown {
  const source = { scores: SCORES, order, rows: STORED.rows } as unknown as LeaderboardSource;
  // `playerName` is no value of a style: it only tells whose score the row is.
  return [1, 80, 95, 400].map((pp) =>
    liveLeaderboard(source, sources({ leaderboard: source }), LIVE, pp, 'A').rows.map(
      ({ playerName: _, ...row }) => row,
    ),
  );
}

/** What a card's style reads of the stored best scores. */
function cardFrame(): unknown {
  const data = sampleSceneData({ online: true, failed: false });
  data.play.pp = 280;
  data.online = {
    ...data.online!,
    topPlays: [400, 300, 200].map((pp) => sampleScore(pp, { title: `Beatmap ${pp}` })),
    topPlayIndex: 2,
    countsAs: { pp: 280, supersededPp: null },
  };
  const values = sceneValues(sceneDataForCard(data, { topPlays: STORED.topPlays as never }));
  return [
    'online.topPlays',
    'online.topPlays.mods',
    'online.topPlays.first',
    'online.topPlayIndex',
    'online.totalPp',
  ].map((name) => values.get(name));
}

describe('rows and best scores stored before a row had one set of values', () => {
  it('are a valid project', () => {
    const stored = storedTimeline();
    Object.assign(stored.video[1]!.clips[0]!, { rows: STORED.rows });
    Object.assign(stored.video[0]!.clips[0]!, { topPlays: STORED.topPlays });
    expect(problemOf(stored)).toBeNull();
  });

  it('draw the same rows of a leaderboard', () => {
    expect(hashOf(boardFrames('pp'))).toBe(
      '57e20bf9b7043cd5260b90ca80d99e9cadb504c39e61c21cbb1e45408b5acd13',
    );
    expect(hashOf(boardFrames('score'))).toBe(
      'bf20949e3028bd848f89fb58fa43edbde927606ea3049eb8130f6832348b0bbd',
    );
  });

  it('draw the same list of best scores', () => {
    expect(hashOf(cardFrame())).toBe(
      '86a62895bb525dd9e821c446e5efb6f97192b9792d90aa72e6faf022ac9680e2',
    );
  });
});
