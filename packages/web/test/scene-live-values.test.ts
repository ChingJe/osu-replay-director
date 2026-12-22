/**
 * What a card reads of a play at a moment, on a small play whose every judgement is chosen here:
 * the grades and accuracies expected are worked out by hand from the games' published rules
 * (osu.ppy.sh/wiki/en/Gameplay/Grade, and .../Gameplay/Accuracy).
 */
import {
  DEFAULT_BOARD_QUERY,
  autoKeyFrames,
  createGame,
  createRules,
  framesFromInputs,
  sceneValues,
} from '@ord/core';
import type { GameInput, RuleSet, SceneData, WidgetSources } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from '../src/export/manual-music.ts';
import { capturingRenderer } from '../src/export/shot-capture.ts';
import { PlaybackSession } from '../src/playback/session.ts';
import { playStartTime } from '../src/playback/start-time.ts';
import type { HudState } from '../src/render/types.ts';
import { sceneDataAt } from '../src/scenes/build-scene-data.ts';
import { LiveValues } from '../src/scenes/live-values.ts';
import { playSources } from './hud-play-frames.ts';
import { makeMap } from './play-helpers.ts';

const DATA: SceneData = sampleSceneData({ online: true, failed: false });

/** How late each circle is clicked (ms): on time is a 300, 50 a 100, 100 a 50; null is not clicked. */
const CLICKS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50, null, 100, 0];
const circleAt = (k: number): number => 1000 + k * 600;
/** A moment at which `n` circles are judged (stable waits 400 ms for a click) and the next is not. */
const after = (n: number): number => circleAt(n - 1) + 450;

/** Plays the clicks by `rules`; the HUD at any later moment asked for. */
function play(rules: RuleSet, sources: WidgetSources): (time: number) => HudState {
  const map = makeMap(CLICKS.map((_, k) => `${100 + (k % 4) * 80},100,${circleAt(k)},1,0`));
  const inputs = CLICKS.flatMap((late, k): GameInput[] => {
    const time = circleAt(k);
    const move: GameInput = { type: 'move', time: time - 200, x: 100 + (k % 4) * 80, y: 100 };
    if (late === null) return [move];
    return [
      move,
      { type: 'press', time: time + late, source: 'auto1' },
      { type: 'release', time: time + late + 40, source: 'auto1' },
    ];
  });
  const frames = framesFromInputs(inputs);
  const music = new ManualMusic();
  const { renderer, captured } = capturingRenderer(() => {});
  const session = new PlaybackSession({
    beatmap: map,
    frames,
    keyFrames: autoKeyFrames(frames),
    createGame: () => createGame(map, { rules }),
    introStart: playStartTime(map, 0),
    renderer,
    music,
    hitSounds: SILENT_HIT_SOUNDS,
    widgets: { sources },
  });
  session.prepare(0);
  session.begin();
  return (time) => {
    music.set(time);
    session.update();
    return captured.frame!.hud;
  };
}

const at = (state: HudState, data: SceneData = DATA): SceneData =>
  sceneDataAt(data, state, DEFAULT_BOARD_QUERY)!;

describe('the play a card shows at a moment', () => {
  // Stable grades by the share of 300s: over 90 % without a miss is S, over 80 % B with a miss.
  // Lazer grades by accuracy: S from 95 %, A from 90 %, B from 80 %. A speed mod changes neither.
  const BY_300S = ['X', 'S', 'B', 'C', 'C'];
  const BY_ACCURACY = ['X', 'A', 'B', 'B', 'B'];
  it.each([
    { name: 'stable', rules: createRules({ client: 'stable', mods: [] }), grades: BY_300S },
    { name: 'lazer', rules: createRules({ client: 'lazer', mods: [] }), grades: BY_ACCURACY },
    {
      name: 'stable with DT',
      rules: createRules({ client: 'stable', mods: [{ acronym: 'DT' }] }),
      grades: BY_300S,
    },
    {
      name: 'lazer with HT',
      rules: createRules({ client: 'lazer', mods: [{ acronym: 'HT' }] }),
      grades: BY_ACCURACY,
    },
  ])('has the accuracy, counts and grade of the judgements so far: $name', ({ rules, grades }) => {
    const hudAt = play(rules, playSources(rules.client));
    const seen = [10, 11, 12, 13, 14].map((n) => at(hudAt(after(n))).play);
    expect(seen.map(({ grade }) => grade)).toEqual(grades);
    // 3000/3000, 3100/3300, 3100/3600, 3150/3900 and 3450/4200.
    [1, 0.939394, 0.861111, 0.807692, 0.821429].forEach((accuracy, k) => {
      expect(seen[k]!.accuracy).toBeCloseTo(accuracy, 6);
    });
    expect(seen.map(({ counts }) => Object.values(counts).join(' '))).toEqual([
      '10 0 0 0',
      '10 1 0 0',
      '10 1 0 1',
      '10 1 1 1',
      '11 1 1 1',
    ]);
    expect(seen.map(({ maxCombo }) => maxCombo)).toEqual([10, 11, 11, 11, 11]);
  });

  it('has the pp and the place of that moment, and no change of the best scores yet', () => {
    const rules = createRules({ client: 'stable', mods: [] });
    const hudAt = play(rules, playSources('stable'));
    // The pp of the sources are the time / 32 every 400 ms: at 5000 ms below the 165 of the fourth
    // of the board, at 5400 ms above.
    const before = at(hudAt(5300));
    const later = at(hudAt(5700));
    expect([before.play.pp, later.play.pp]).toEqual([156.25, 168.75]);
    expect([before.online?.leaderboardRank, later.online?.leaderboardRank]).toEqual([5, 4]);
    const values = sceneValues(later);
    expect(values.get('play.pp')).toBe(168.75);
    expect(values.get('online.topPlays')).toHaveLength(DATA.online!.topPlays.length);
    // What does not belong to the moment is the play's own.
    for (const key of ['mods', 'client', 'ssPp'] as const) {
      expect(later.play[key]).toEqual(DATA.play[key]);
    }
    expect(later.beatmap).toBe(DATA.beatmap);
    expect(later.player).toBe(DATA.player);
  });

  it('has failed from the moment the play is marked failed, not before', () => {
    const rules = createRules({ client: 'lazer', mods: [] });
    const hudAt = play(rules, { ...playSources('lazer'), markedFailTime: 5000 });
    const before = at(hudAt(4900)).play;
    const later = at(hudAt(5100)).play;
    expect(before.failed).toBeNull();
    expect(before.pp).not.toBeNull();
    expect(later.failed).toEqual({ atMs: 4000, fraction: 4000 / 13_000 });
    expect([later.pp, later.fcPp]).toEqual([null, null]);
  });

  it('has what the HUD has while the pp and the boards are not loaded', () => {
    const rules = createRules({ client: 'stable', mods: [] });
    const state = play(rules, playSources('stable'))(after(12));
    const loading = at({ ...state, widgets: null, widgetSources: null });
    expect(loading.play).toMatchObject({
      score: state.score,
      accuracy: state.accuracy,
      maxCombo: 11,
      counts: state.judgements,
    });
    expect([loading.play.pp, loading.play.fcPp, loading.play.failed]).toEqual([null, null, null]);
    expect(loading.online?.leaderboardRank).toBeNull();
    const values = sceneValues(loading);
    for (const name of ['play.grade', 'play.grade.colour', 'play.pp.text']) {
      expect(values.get(name), name).toBeNull();
    }
  });
});

describe('the values made for the moments of a play', () => {
  it('are those made afresh, and are worked out again only when something changed', () => {
    const rules = createRules({ client: 'stable', mods: [] });
    const hudAt = play(rules, playSources('stable'));
    const make = vi.fn((data: SceneData) => sceneValues(data));
    const live = new LiveValues(DATA, DEFAULT_BOARD_QUERY, make);
    for (let time = 900; time < circleAt(14); time += 100) {
      const state = hudAt(time);
      expect(live.at(state), `at ${time} ms`).toEqual(sceneValues(at(state)));
    }
    expect(make).toHaveBeenCalledTimes(1);
    live.reset();
    live.at(hudAt(circleAt(14)));
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('are those made afresh in a play that is marked failed and goes on', () => {
    const rules = createRules({ client: 'lazer', mods: [] });
    const hudAt = play(rules, { ...playSources('lazer'), markedFailTime: 5000 });
    const live = new LiveValues(DATA, DEFAULT_BOARD_QUERY, (data) => sceneValues(data));
    expect(live.at(hudAt(4900)).get('play.failedAt')).toBeNull();
    const failed = live.at(hudAt(5100));
    expect(failed.get('play.failedAt.text')).toBe('0:04');
    expect(failed).toEqual(sceneValues(at(hudAt(5100))));
  });

  it('have the place on the board of the card', () => {
    const rules = createRules({ client: 'stable', mods: [] });
    const sources = playSources('stable');
    const board = sources.boards(DEFAULT_BOARD_QUERY)!;
    const own = { ...DEFAULT_BOARD_QUERY, boardSize: 1 };
    const boards = (query: typeof DEFAULT_BOARD_QUERY) =>
      query === own ? { ...board, scores: board.scores.slice(0, 1) } : board;
    const state = play(rules, { ...sources, boards })(5300);
    const rankOn = (query: typeof DEFAULT_BOARD_QUERY) =>
      new LiveValues(DATA, query, (data) => sceneValues(data))
        .at(state)
        .get('online.leaderboardRank');
    expect([rankOn(DEFAULT_BOARD_QUERY), rankOn(own)]).toEqual([5, 2]);
  });

  it('do not reach another card of the same play', () => {
    const rules = createRules({ client: 'stable', mods: [] });
    const hudAt = play(rules, playSources('stable'));
    const [one, other] = [0, 1].map(
      () => new LiveValues(DATA, DEFAULT_BOARD_QUERY, (data) => sceneValues(data)),
    ) as [LiveValues, LiveValues];
    const early = new Map(one.at(hudAt(after(10))));
    other.at(hudAt(after(14)));
    expect(one.at(hudAt(after(14)))!.get('play.grade')).toBe('C');
    expect(early.get('play.grade')).toBe('SS');
  });
});
