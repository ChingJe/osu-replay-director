/**
 * Whether the cards of a project draw the play's place, worked out when a job is made on the
 * command line (`judgeCardsOfExportPlay`): from the play's data before any board is asked for. A
 * play of a known player has a place, an Auto play has none, and a project without cards has
 * nothing to judge.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, createRules, parseBeatmap, processBeatmap } from '@ord/core';
import type { Game, Replay } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER } from '../../../test-support/scene-data.ts';
import { judgeCardsOfExportPlay } from '../src/export/job-card-places.ts';
import type { ExportPlay } from '../src/export/export-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { clipsOf, contextFor, pairOf } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const PARSED = parseBeatmap(
  osuFile({ hitObjects: ['100,100,1000,1,0', '200,200,61000,1,0'] }),
  'stable',
);
const GAME = {
  score: 123_456,
  accuracy: 0.97,
  maxCombo: 2,
  counts: { count300: 2, count100: 0, count50: 0, countMiss: 0 },
  grade: 'S',
} as unknown as Game;
const WITH_CARD = pairOf(
  newTimeline(),
  contextFor(BUILTIN_STYLES, FACTS),
  'scene:results',
  null,
).timeline;
const CARD = clipsOf(WITH_CARD).find(
  (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results',
)!;

/** The play of `player` (none: Auto) as an export loads it. */
function played(player: typeof SAMPLE_USER | null): ExportPlay {
  return {
    play: {
      data: {
        parsed: PARSED,
        beatmap: processBeatmap(PARSED, { mods: [] }),
        backgroundUrl: null,
      } as unknown as PlayData,
      rules: createRules({ client: 'stable', mods: [] }),
      replay: player === null ? null : ({ timestamp: 1_700_000_000_000 } as Replay),
      startTime: 0,
    },
    events: [],
    result: GAME,
  } as unknown as ExportPlay;
}

/** A bridge that answers nothing: the judgement needs no website and no calculator. */
const BRIDGE = { invoke: async () => ({ ok: false as const, error: 'none' }) } as never;

function judge(timeline: typeof WITH_CARD, player: typeof SAMPLE_USER | null) {
  return judgeCardsOfExportPlay(timeline, {
    bridge: BRIDGE,
    played: played(player),
    beatmapKey: { setId: 'imported:set', md5: 'ab'.repeat(16) },
    online: { beatmap: null, player, avatars: [] },
    playerName: player === null ? 'Auto' : player.username,
  });
}

describe('the judgement a command-line export makes of its cards', () => {
  it('says a card of a play of a known player draws its place, and one of an Auto play draws none', async () => {
    expect((await judge(WITH_CARD, SAMPLE_USER))?.(CARD)).toBe(true);
    expect((await judge(WITH_CARD, null))?.(CARD)).toBe(false);
  });

  it('judges nothing for a project without a card', async () => {
    const without = { ...WITH_CARD, video: WITH_CARD.video.map((t) => ({ ...t, clips: [] })) };
    expect(await judge(without, SAMPLE_USER)).toBeUndefined();
  });

  it('judges nothing, so every board is asked for, when the judgement cannot be made', async () => {
    const broken = judgeCardsOfExportPlay(WITH_CARD, {
      bridge: BRIDGE,
      // A play with no beatmap data to judge from.
      played: { ...played(SAMPLE_USER), play: {} } as unknown as ExportPlay,
      beatmapKey: { setId: 'imported:set', md5: 'ab'.repeat(16) },
      online: { beatmap: null, player: SAMPLE_USER, avatars: [] },
      playerName: SAMPLE_USER.username,
    });
    expect(await broken).toBeUndefined();
  });
});
