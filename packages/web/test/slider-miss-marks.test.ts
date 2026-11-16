import { describe, expect, it } from 'vitest';
import { createGame, createRules } from '@ord/core';
import type { GameEvent, GameFrame } from '@ord/core';
import {
  LEGACY_MISS_MARK_DURATION,
  createMissMarkState,
  legacyMissMark,
  missMarkKind,
} from '../src/render/anim/slider-miss-mark.ts';
import { missMarkLook, resolveMissMarkLook } from '../src/render/slider-miss-look.ts';
import type { SkinImage, SkinImageSource, SkinResolver } from '../src/skin/types.ts';
import { PlayStates } from '../src/playback/play-states.ts';
import { SLIDER, makeMap } from './play-helpers.ts';

const state = createMissMarkState();

describe('which results show a mark', () => {
  it('shows a missed tail and a missed tick, repeat or head only', () => {
    expect(missMarkKind('ignoreMiss')).toBe('ignoreMiss');
    expect(missMarkKind('largeTickMiss')).toBe('largeTickMiss');
    for (const result of [
      0,
      50,
      100,
      300,
      'largeTickHit',
      'sliderTailHit',
      'smallTickMiss',
    ] as const) {
      expect(missMarkKind(result)).toBeNull();
    }
  });
});

describe('the mark of a skin image', () => {
  it('fades in, shrinks from 1.2 and fades out from 250 ms', () => {
    legacyMissMark(state, 0, false);
    expect(state).toEqual({ alpha: 0, scale: 1.2 });
    legacyMissMark(state, 60, false);
    expect(state.alpha).toBeCloseTo(0.5, 6);
    expect(state.scale).toBeCloseTo(1.2 - 0.2 * 0.36, 6);
    legacyMissMark(state, 100, false);
    expect(state.alpha).toBeCloseTo(100 / 120, 6);
    expect(state.scale).toBe(1);
    legacyMissMark(state, 120, false);
    expect(state.alpha).toBe(1);
    legacyMissMark(state, 250, false);
    expect(state.alpha).toBe(1);
    legacyMissMark(state, 550, false);
    expect(state.alpha).toBeCloseTo(0.5, 6);
    legacyMissMark(state, LEGACY_MISS_MARK_DURATION, false);
    expect(state.alpha).toBe(0);
    legacyMissMark(state, -1, false);
    expect(state.alpha).toBe(0);
  });

  it('only fades like a hit when the image is animated', () => {
    legacyMissMark(state, 300, true);
    expect(state).toEqual({ alpha: 1, scale: 1 });
    legacyMissMark(state, 800, true);
    expect(state.alpha).toBeCloseTo(1 - 300 / 600, 6);
  });
});

describe('the look a skin gives a mark', () => {
  it('takes the image of the beatmap or the selected skin', () => {
    expect(missMarkLook('skin', null, 2.5)).toBe('texture');
    expect(missMarkLook('beatmap', 'skin', 1)).toBe('texture');
    expect(missMarkLook('skin', 'skin', 1)).toBe('texture');
  });

  it('shows nothing for a version 1 skin that has the slider point image but not the mark', () => {
    expect(missMarkLook(null, 'skin', 1)).toBe('none');
    // The fallback skin is not asked either.
    expect(missMarkLook('fallback', 'skin', 1)).toBe('none');
    expect(missMarkLook(null, 'skin', 1.9)).toBe('none');
  });

  it('goes on to the fallback skin otherwise, and shows nothing when none has the image', () => {
    expect(missMarkLook(null, null, 1)).toBe('none');
    expect(missMarkLook(null, 'skin', 2)).toBe('none');
    expect(missMarkLook(null, 'fallback', 1)).toBe('none');
    expect(missMarkLook('fallback', null, 1)).toBe('texture');
    expect(missMarkLook('fallback', 'skin', 2)).toBe('texture');
  });

  it("takes the classic skin's image for a skin that lacks it, like lazer", () => {
    // A modern skin without a mark image: the built-in skin's cross is drawn, not nothing.
    expect(missMarkLook('fallback', null, 2.7)).toBe('texture');
    expect(missMarkLook('fallback', 'fallback', 1)).toBe('texture');
  });
});

/** A resolver whose images come from `files` (element name to where it is found). */
function skinWith(files: Record<string, SkinImageSource>, version: number): SkinResolver {
  const image = (name: string): SkinImage | null =>
    files[name] === undefined ? null : { url: name, scale: 1, source: files[name]! };
  return {
    ini: { general: { version } },
    image,
    fallbackImage: image,
    animation: (name: string) => {
      const found = image(name);
      return found === null ? [] : [found];
    },
    sample: () => null,
  } as unknown as SkinResolver;
}

describe('the look of each mark in a skin', () => {
  it('looks for sliderendmiss with sliderpoint10 and slidertickmiss with sliderpoint30', () => {
    // A version 1 skin with only the tail's slider point image: the tail's mark is withheld, the tick's is not.
    const skin = skinWith({ sliderpoint10: 'skin' }, 1);
    expect(resolveMissMarkLook(skin, 'ignoreMiss')).toBe('none');
    expect(resolveMissMarkLook(skin, 'largeTickMiss')).toBe('none');
    const other = skinWith({ sliderpoint30: 'skin' }, 1);
    expect(resolveMissMarkLook(other, 'ignoreMiss')).toBe('none');
    expect(resolveMissMarkLook(other, 'largeTickMiss')).toBe('none');
  });

  it('takes sliderendmiss for a tail and slidertickmiss for a tick', () => {
    const skin = skinWith({ sliderendmiss: 'skin' }, 2.5);
    expect(resolveMissMarkLook(skin, 'ignoreMiss')).toBe('texture');
    expect(resolveMissMarkLook(skin, 'largeTickMiss')).toBe('none');
    const other = skinWith({ slidertickmiss: 'skin' }, 2.5);
    expect(resolveMissMarkLook(other, 'ignoreMiss')).toBe('none');
    expect(resolveMissMarkLook(other, 'largeTickMiss')).toBe('texture');
  });
});

describe('the marks kept for a play', () => {
  // The slider of `play-helpers`: head, three ticks of the spans... all missed by a play with no input.
  const map = makeMap([SLIDER]);
  const noInput: GameFrame[] = [{ time: 0, position: { x: 0, y: 0 }, keys: [] }];

  function marksOf(client: 'lazer' | 'stable', mods: { acronym: string }[] = []) {
    const game = createGame(map, { rules: createRules({ client, mods }) });
    const states = new PlayStates(map, client);
    const events: GameEvent[] = [];
    for (const frame of noInput) events.push(...game.applyFrame(frame));
    events.push(...game.endInput(), ...game.advance(5000));
    for (const event of events) states.apply(event);
    return { events, marks: states.objects[0]!.sliderMisses, state: states.objects[0]! };
  }

  it('has a mark for every missed point, at its time, under lazer’s rules', () => {
    const { events, marks } = marksOf('lazer');
    const points = events.filter((event) => event.type === 'sliderPoint');
    expect(points.length).toBeGreaterThan(0);
    expect(marks).not.toBeNull();
    for (const point of points) {
      if (point.type !== 'sliderPoint') continue;
      const kind = missMarkKind(point.result);
      const mark = marks!.find((m) => m.eventIndex === point.eventIndex);
      if (kind === null) expect(mark).toBeUndefined();
      else expect(mark).toEqual({ eventIndex: point.eventIndex, kind, time: point.time });
    }
    expect(marks!.some((m) => m.kind === 'ignoreMiss')).toBe(true);
    expect(marks!.some((m) => m.kind === 'largeTickMiss')).toBe(true);
  });

  it('has none under stable’s rules, which emit the same results', () => {
    const { events, marks } = marksOf('stable');
    expect(
      events.some((event) => event.type === 'sliderPoint' && missMarkKind(event.result) !== null),
    ).toBe(true);
    expect(marks).toBeNull();
  });
});

describe("a slider head's own result", () => {
  const map = makeMap([SLIDER]);
  const noInput: GameFrame[] = [{ time: 0, position: { x: 0, y: 0 }, keys: [] }];

  function stateOf(client: 'lazer' | 'stable', mods: { acronym: string }[] = []) {
    const game = createGame(map, { rules: createRules({ client, mods }) });
    const states = new PlayStates(map, client);
    const events: GameEvent[] = [];
    for (const frame of noInput) events.push(...game.applyFrame(frame));
    events.push(...game.endInput(), ...game.advance(5000));
    for (const event of events) states.apply(event);
    return states.objects[0]!;
  }

  it('is kept when lazer judges the head like a circle, a miss included', () => {
    const state = stateOf('lazer');
    expect(state.headResult).toBe(0);
    expect(state.headJudgedTime).not.toBeNull();
  });

  it('is not kept when the head is only hit or missed: Classic, and stable', () => {
    expect(stateOf('lazer', [{ acronym: 'CL' }]).headResult).toBeNull();
    expect(stateOf('stable').headResult).toBeNull();
  });
});
