import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { createGame } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import { playFrames } from '../src/game/playback.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { recordKeys } from '../src/hud/key-record.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import { lazyStandardisedScores, standardisedScores } from '../src/hud/standardised-score.ts';
import type { ScoredPlay } from '../src/hud/standardised-score.ts';
import type { AppliedMod } from '../src/mods.ts';
import { createRules } from '../src/rules/create.ts';
import { PackBeatmap } from '../src/style-packs/run/beatmap-facts.ts';
import { buildPackPlayData } from '../src/style-packs/run/play-data.ts';
import { STANDARDISED_SCORE_TRACK } from '../src/style-packs/sided-names.ts';
import type { RulesClient } from '../src/types.ts';
import { makeMap, ofType } from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';
import { frame, tap } from './lazer-helpers.ts';
import { playInputs } from './play-inputs.ts';

// The expected scores are worked out by hand from lazer's formula:
// 500,000 x accuracy x comboProgress + 500,000 x accuracy^5 x progress + bonus, rounded,
// times the mods' multiplier (0.985 for Classic alone), rounded.

const CIRCLES: MapOptions = { hitObjects: ['256,192,1000,1,0', '256,192,2000,1,0'] };
const SLIDER: MapOptions = { hitObjects: ['100,192,1000,2,0,L|240:192,1,140'] };

interface Played {
  readonly game: Game;
  readonly play: ScoredPlay;
}

function played(
  map: MapOptions,
  frames: readonly GameFrame[],
  client: RulesClient = 'stable',
  mods: readonly AppliedMod[] = [],
  playedAt?: number,
): Played {
  const rules = createRules({ client, mods, ...(playedAt === undefined ? {} : { playedAt }) });
  const beatmap = makeMap(map, rules.mods);
  const game = createGame(beatmap, { rules });
  const events = playFrames(game, frames);
  return { game, play: { rules, beatmap, events } };
}

const last = (play: ScoredPlay): number | undefined => standardisedScores(play).at(-1)?.value;

/** Both circles of `CIRCLES`, the second `late` ms after its time. */
const twoTaps = (late = 0): GameFrame[] => [
  ...tap(1000, 256, 192),
  ...tap(2000 + late, 256, 192),
  frame(3000, 256, 192),
];

describe('the score of a play on the scale of a million', () => {
  it('gives a stable play that hits everything a million times the Classic multiplier', () => {
    expect(last(played(CIRCLES, twoTaps()).play)).toBe(985_000);
  });

  it('counts the results of a stable play as lazer does', () => {
    // 300 and 100: accuracy 2/3, every combo kept: 333,333.33 + 65,843.62 = 399,177.
    expect(last(played(CIRCLES, twoTaps(50)).play)).toBe(393_189);
  });

  it('judges a stable slider end as Classic does', () => {
    const held = [
      frame(1000, 100, 192, ['left']),
      frame(1250, 170, 192, ['left']),
      frame(1500, 240, 192, ['left']),
      frame(1510, 240, 192),
      frame(3000, 240, 192),
    ];
    expect(last(played(SLIDER, held).play)).toBe(985_000);
    const dropped = [frame(1000, 100, 192, ['left']), frame(1100, 128, 192), frame(3000, 0, 0)];
    // Head 30, end 0 of 10, slider 100 of 300: accuracy 130/340, every combo portion kept:
    // 191,176.47 + 4,085.94 = 195,262.
    expect(last(played(SLIDER, dropped).play)).toBe(192_333);
  });

  it("uses lazer's multipliers for the replay's mods", () => {
    // Hidden 1.04 with Classic 0.985.
    expect(last(played(CIRCLES, twoTaps(), 'stable', [{ acronym: 'HD' }]).play)).toBe(1_024_400);
  });

  it('gives a small bonus per scored spin and a large one per bonus spin', () => {
    const rules = createRules({ client: 'stable' });
    const beatmap = makeMap({ od: 0, hitObjects: ['256,192,1000,12,0,3000'] });
    const game = createGame(beatmap, { rules });
    const events = playInputs(game, generateAutoInputs(beatmap), 4000);
    const spins = ofType(events, 'spinnerSpin');
    const small = spins.filter((spin) => spin.scoreGained === 100).length;
    const large = spins.filter((spin) => spin.scoreGained === 1100).length;
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(0);
    const play: ScoredPlay = { rules, beatmap, events };
    expect(last(play)).toBe(Math.round((1_000_000 + 10 * small + 50 * large) * 0.985));
  });

  it.each([
    ['stable', 450_250],
    ['lazer', 457_107],
  ] as const)('counts nothing judged after a %s play failed', (client, total) => {
    const { play } = played(CIRCLES, twoTaps(), client);
    const first = play.events.findIndex((event) => event.type === 'judgement');
    const failed: GameEvent = { type: 'failed', time: play.events[first]!.time };
    const events = play.events.toSpliced(first + 1, 0, failed);
    // One circle of two: 500,000 x 1 / (1 + sqrt 2) + 250,000 = 457,107, times Classic's 0.985
    // for the stable play.
    expect(last({ ...play, events })).toBe(total);
  });

  it("is a lazer play's own score, of its sliders and spinners too", () => {
    const held = [frame(1000, 100, 192, ['left']), frame(1100, 128, 192), frame(3000, 0, 0)];
    for (const { game, play } of [
      played(CIRCLES, twoTaps(50), 'lazer'),
      played(SLIDER, held, 'lazer'),
    ]) {
      expect(game.score).toBeGreaterThan(0);
      expect(last(play)).toBe(game.score);
    }
    const rules = createRules({ client: 'lazer' });
    const beatmap = makeMap({ od: 0, hitObjects: ['256,192,1000,12,0,3000'] });
    const game = createGame(beatmap, { rules });
    const events = playInputs(game, generateAutoInputs(beatmap), 4000);
    expect(ofType(events, 'spinnerSpin').filter((spin) => spin.bonus).length).toBeGreaterThan(0);
    expect(last({ rules, beatmap, events })).toBe(game.score);
  });

  it("counts a lazer play of an older release with today's multipliers", () => {
    const oneOfTwo = [...tap(1000, 256, 192), frame(3000, 256, 192)];
    const hidden = [{ acronym: 'HD' }];
    const old = played(CIRCLES, oneOfTwo, 'lazer', hidden, Date.UTC(2024, 0, 1));
    // 300 and a miss: 500,000 x 1/2 x 1 / (1 + sqrt 2) + 500,000 / 32 = 119,178.39. That
    // release rounded once, after its 1.06 for Hidden.
    expect(old.game.score).toBe(126_329);
    // Today's game rounds, takes 1.04 and rounds again.
    expect(last(old.play)).toBe(123_945);
  });

  it('is the track a pack glides a comparison’s score along, beside the client’s own', () => {
    const rules = createRules({ client: 'stable' });
    const beatmap = makeMap(CIRCLES);
    const { events, record } = recordPlay(createGame(beatmap, { rules }), twoTaps());
    const data = buildPackPlayData({
      record,
      keys: recordKeys([], beatmap, record),
      beatmap: new PackBeatmap(beatmap),
      events,
      standardisedScores: lazyStandardisedScores({ rules, beatmap, events }),
    });
    expect(data.valueAt(STANDARDISED_SCORE_TRACK, 2000)).toBe(985_000);
    expect(data.valueAt('score', 2000)).toBe(record.scores.at(-1)!.value);
    expect(data.lag(STANDARDISED_SCORE_TRACK, 2000, 400, (t) => t)).toBeGreaterThan(0);
  });

  it('has an entry for every judgement that changes it, in time order', () => {
    const scores = standardisedScores(played(CIRCLES, twoTaps()).play);
    expect(scores.map((entry) => entry.time)).toEqual([1000, 2000]);
  });
});
