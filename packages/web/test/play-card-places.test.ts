/**
 * Whether the cards of a project draw the play's place, worked out when a playback starts
 * (`cardPlacesOfPlay`): from the play's data without any board and without the player's best
 * scores. An Auto play, a failed play and a player the website does not know have no place on the
 * map; a play of a known player has.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, createRules, parseBeatmap, processBeatmap } from '@ord/core';
import type { Game, Replay, WidgetSources } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER } from '../../../test-support/scene-data.ts';
import type { PlayData } from '../src/playback/load.ts';
import type { CardPlacesInput } from '../src/playback/playback-setup.ts';
import { cardPlacesOfPlay } from '../src/export/play-card-places.ts';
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
const CARD = clipsOf(
  pairOf(newTimeline(), contextFor(BUILTIN_STYLES, FACTS), 'scene:results', null).timeline,
).find((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results')!;

/** What a playback has of a play of `player` (none: Auto), failed at `failAt` (none: not failed). */
function input(player: typeof SAMPLE_USER | null, failAt: number | null = null): CardPlacesInput {
  const rules = createRules({ client: 'stable', mods: [] });
  const sources = {
    client: 'stable',
    mods: [],
    clockRate: 1,
    firstObjectTime: 1000,
    lastObjectEnd: 61_000,
    player,
    playerName: player === null ? 'Auto' : player.username,
    difficulty: null,
    performance: null,
    markedFailTime: failAt,
    sliderBreakTimes: [],
    boards: () => null,
  } as unknown as WidgetSources;
  return {
    sources,
    online: { beatmap: null, player, avatars: [] },
    play: {
      data: {
        parsed: PARSED,
        beatmap: processBeatmap(PARSED, { mods: [] }),
        backgroundUrl: null,
      } as unknown as PlayData,
      rules,
      replay: player === null ? null : ({ timestamp: 1_700_000_000_000 } as Replay),
    },
    result: GAME,
  };
}

describe('the judgement a playback makes of its cards', () => {
  it('says a card of a play of a known player draws its place', () => {
    expect(cardPlacesOfPlay(input(SAMPLE_USER))?.(CARD, 'horizontal')).toBe(true);
  });

  it('says a card of an Auto play draws none', () => {
    expect(cardPlacesOfPlay(input(null))?.(CARD, 'horizontal')).toBe(false);
  });

  it('says a card of a failed play draws none', () => {
    expect(cardPlacesOfPlay(input(SAMPLE_USER, 20_000))?.(CARD, 'horizontal')).toBe(false);
  });
});
