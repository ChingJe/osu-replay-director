/** What a card of two plays is drawn with: each side's play, and what was typed for its player. */
import { CLASSIC_THEME, validateStylePack } from '@ord/core';
import type { CardChanges, SceneData } from '@ord/core';
import { PerPlay } from '@ord/core/edit';
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SAMPLE_USER, sampleSceneData } from '../../../test-support/scene-data.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { withCards, pairCard } from '../../core/test/two-plays-card-fixtures.ts';
import { PlaysShown } from '../src/export/compose/plays-shown.ts';
import { listsBestScores } from '../src/export/job-online.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import type { HudState } from '../src/render/types.ts';
import type { CardSide, SceneView } from '../src/scenes/scene-view.ts';

fakeTextMeasuring();
vi.mock('../src/scenes/scene-images.ts', () => ({ loadTexture: () => Promise.resolve(null) }));
vi.mock('../src/render/hud/font.ts', async (original) => ({
  ...(await original<typeof import('../src/render/hud/font.ts')>()),
  loadHudFont: () => Promise.resolve(),
}));
const { viewOfCard } = await import('../src/scenes/card-source.ts');

const ID = 'test:results.pair';
const line = (id: string, text: string, y: number) => ({
  type: 'text',
  id,
  text,
  x: 0,
  y,
  size: 20,
});
const sideText = (side: string): string =>
  [
    `{${side}.player.name}`,
    `{${side}.play.accuracy.text}`,
    `{${side}.play.grade}`,
    `{${side}.pp == null ? 'no pp' : fixed(${side}.pp, 1)}`,
    `{${side}.score == null ? 'no score' : fixed(${side}.score, 0)}`,
    `{${side}.failed.time == null ? 'not failed' : fixed(${side}.failed.time, 0)}`,
  ].join(' | ');
const MANIFEST = {
  format: 'osu-replay-director/style',
  formatVersion: 6,
  id: ID,
  type: 'results',
  name: 'Pair',
  version: '1.0.0',
  author: 'tester',
  license: 'CC0-1.0',
  plays: 2,
  box: { width: 1920, height: 1080, resize: 'scale' },
  place: { x: 0, y: 0 },
  scene: { natural: 4000 },
  root: [line('left', sideText('left'), 0), line('right', sideText('right'), 40)],
};

beforeAll(() => {
  const checked = validateStylePack(structuredClone(MANIFEST), [], { allowBuiltin: false });
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  const { manifest, needs } = checked.pack;
  setInstalledPacks([{ sha256: 'a'.repeat(64), manifest, needs }]);
});
afterAll(() => setInstalledPacks([]));

function dataOf(name: string, accuracy: number, userId: number): SceneData {
  const data = sampleSceneData({ online: true, failed: false });
  return {
    ...data,
    player: { ...data.player, name, online: { ...SAMPLE_USER, userId } },
    play: { ...data.play, accuracy, grade: 'A', pp: accuracy * 100 },
  };
}
const FIRST = dataOf('Ostrelle', 0.98, 4_200_000_001);
const SECOND = dataOf('Marlowick', 0.91, 4_200_000_002);

const view = (options: Record<string, string> = {}, own: CardChanges = {}): Promise<SceneView> =>
  viewOfCard(
    {
      data: FIRST,
      dataFor: () => FIRST,
      avatarUrl: null,
      second: { data: SECOND, dataFor: () => SECOND, avatarUrl: null },
    },
    {
      kind: 'results',
      choice: { styleId: ID, options: { left: 'first', ...options }, theme: CLASSIC_THEME },
      own,
    },
  );

function textsOf(drawn: SceneView): string[] {
  const found: string[] = [];
  const walk = (node: Container): void => {
    if (node instanceof Text) found.push(node.text);
    for (const child of node.children) walk(child as Container);
  };
  walk(drawn.display as unknown as Container);
  return found;
}

/** A play at a moment, or at its end, as a comparison is given it. */
const hud = (pp: number, score: number, over: Partial<HudState> = {}): HudState =>
  ({
    score,
    accuracy: 0.5,
    combo: 1,
    maxCombo: 1,
    judgements: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
    hitError: { unstableRate: null },
    widgets: { time: 0, grade: 'B', pp: { current: pp, fcNow: pp } },
    widgetSources: { markedFailTime: null, sliderBreakTimes: [], player: null, boards: () => null },
    standardisedScores: () => [{ time: 0, value: score }],
    ...over,
  }) as unknown as HudState;
const side = (play: 1 | 2, state: HudState, live = false): CardSide => ({
  play,
  live: live ? state : null,
  shown: { state, glideTime: live ? 1000 : Number.POSITIVE_INFINITY },
});

describe('a card of two plays', () => {
  it('writes each play on its side, by its own result and what the two are compared by', async () => {
    const card = await view();
    const sides = [side(1, hud(310.4, 612_000)), side(2, hud(88.8, 701_000))] as const;
    card.update(3000, 4000, { live: null, sides, finalTag: false });
    expect(textsOf(card)).toEqual([
      'Ostrelle | 98.00% | A | 310.4 | 612000 | not failed',
      'Marlowick | 91.00% | A | 88.8 | 701000 | not failed',
    ]);
    card.update(3000, 4000, { live: null, sides: [sides[1], sides[0]], finalTag: false });
    expect(textsOf(card).map((text) => text.split(' ')[0])).toEqual(['Marlowick', 'Ostrelle']);
    card.destroy();
  });

  it('writes one play at a moment beside the result of the other, and where one failed', async () => {
    const card = await view();
    const failed = hud(88.8, 701_000, {
      widgetSources: {
        markedFailTime: 84_000,
        firstObjectTime: 0,
        lastObjectEnd: 100_000,
        clockRate: 1,
      } as never,
    });
    const live = hud(100, 250_000);
    card.update(3000, 4000, {
      live,
      sides: [side(1, live, true), side(2, failed)],
      finalTag: false,
    });
    expect(textsOf(card)).toEqual([
      'Ostrelle | 50.00% | B | 100.0 | 250000 | not failed',
      'Marlowick | 91.00% | A | 88.8 | 701000 | 84000',
    ]);
    card.destroy();
  });

  it('has what the card typed for each player, and stands by the option without a clip', async () => {
    const own = { player: { name: 'Typed One' }, secondPlayer: { name: 'Typed Two' } };
    const card = await view({ left: 'second' }, own);
    card.update(3000, 4000);
    expect(textsOf(card).map((text) => text.split(' | ')[0])).toEqual(['Typed Two', 'Typed One']);
    card.update(3000, 4000, {
      live: null,
      finalTag: false,
      own: { player: { name: 'Typed One' }, secondPlayer: { name: 'Another' } },
    });
    expect(textsOf(card).map((text) => text.split(' | ')[0])).toEqual(['Another', 'Typed One']);
    card.destroy();
  });
});

describe('what a card shows of the plays', () => {
  const ends = new PerPlay(hud(310, 612_000), [[2, hud(88, 701_000)]]);
  const played = new PerPlay(facts({}, { decidedAt: 59_000 }), [
    [2, facts({ end: 40_000, failTime: 40_000 }, { decidedAt: 40_000 })],
  ]);
  const moment = hud(50, 1000);
  const shown = new PlaysShown({ facts: played, results: ends }, () => moment);
  const replay = { kind: 'replay', time: 45_000, glideTime: 45_000, session: 's' } as const;

  it('is the result of each play from its own last judgement on', () => {
    expect(shown.cardSide(replay, 0)).toMatchObject({ play: 1, live: moment });
    expect(shown.cardSide({ ...replay, play: 2 }, 0)).toEqual({
      play: 2,
      live: null,
      shown: { state: ends.of(2), glideTime: Number.POSITIVE_INFINITY },
    });
    expect(shown.cardSide({ kind: 'result' }, 0)).toMatchObject({ play: 1, live: null });
  });

  it('is nothing where a playback is not there', () => {
    const none = new PlaysShown({ facts: played, results: ends }, () => null);
    expect(none.cardSide(replay, 0)).toBeNull();
  });
});

describe('the player’s best scores', () => {
  it('are not asked for by a video whose cards are of two plays', () => {
    const pair = pairCard('card', 63_000, null);
    expect(listsBestScores(withCards(pair))).toBe(false);
    const one = { ...pair, id: 'one', styleId: 'builtin:results.arc', options: {} };
    expect(listsBestScores(withCards(pair, one))).toBe(true);
  });
});
