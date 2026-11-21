/**
 * The pack of a scene: its `scene` timing and box, the defaults of its timing and the clock a
 * scene runs on.
 */
import { describe, expect, it } from 'vitest';
import {
  SCENE_DEFAULTS,
  enterEnd,
  sceneClock,
  sceneTimingOf,
} from '../src/style-pack/scene-timing.ts';
import { CARD_IN_MS, CARD_OUT_MS } from '../src/scenes/template-parts.ts';
import type { SceneTiming } from '../src/style-pack/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-pack/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A pack of a scene: the whole frame, a natural length of 4.2 s and one text. */
function scenePack(change: Json = {}, text = '{player.name}'): Json {
  return {
    ...minimalPack(),
    id: 'test:playerCard.plain',
    type: 'playerCard',
    name: 'Plain card',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4200 },
    root: [{ type: 'text', text, x: 100, y: 100, size: 40 }],
    ...change,
  };
}

function check(pack: Json) {
  return validateStylePack(pack, ['style.json']);
}

function problems(pack: Json): string[] {
  const result = check(pack);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the scene of a pack', () => {
  it('is accepted with only the natural length', () => {
    expect(problems(scenePack())).toEqual([]);
  });

  it('is required for a scene’s pack, and of no use to any other', () => {
    expect(problems(scenePack({ scene: undefined }))).toEqual([
      'scene: must be { natural }: how long the scene is, at its natural length',
    ]);
    expect(problems({ ...minimalPack(), scene: { natural: 4000 } })).toEqual([
      'scene: is only for the pack of a scene',
    ]);
    for (const type of ['playerCard', 'beatmapCard', 'results']) {
      expect(problems(scenePack({ type, id: `test:${type}.plain` }))).toEqual([]);
    }
  });

  it('keeps to the keys it knows, and the ranges of each', () => {
    expect(problems(scenePack({ scene: { natural: 4200, extra: 1 } }))).toEqual([
      'scene.extra: is not a property of scene',
    ]);
    const scenes: [SceneTiming | Json, string][] = [
      [{ natural: 999 }, 'scene.natural: must be a number from 1000 to 10000'],
      [{ natural: 10_001 }, 'scene.natural: must be a number from 1000 to 10000'],
      [{ natural: '4000' }, 'scene.natural: must be a number from 1000 to 10000'],
      [{}, 'scene.natural: must be a number from 1000 to 10000'],
      [{ natural: 4000, settle: 4001 }, 'scene.settle: must be a number from 0 to 4000'],
      [{ natural: 4000, settle: -1 }, 'scene.settle: must be a number from 0 to 4000'],
      [{ natural: 4000, in: 2001 }, 'scene.in: must be a number from 0 to 2000'],
      [{ natural: 4000, out: -5 }, 'scene.out: must be a number from 0 to 2000'],
    ];
    for (const [scene, message] of scenes) {
      expect(problems(scenePack({ scene })), JSON.stringify(scene)).toEqual([message]);
    }
    for (const scene of [
      { natural: 1000 },
      { natural: 10_000, settle: 10_000, in: 0, out: 2000 },
      { natural: 4000, settle: 0 },
    ]) {
      expect(problems(scenePack({ scene })), JSON.stringify(scene)).toEqual([]);
    }
  });

  it('holds the background to the range of a background clip', () => {
    const background = (value: Json): string[] =>
      problems(scenePack({ scene: { natural: 4200, background: value } }));
    expect(background({ blur: 28, dim: 0.7, colour: '#0c1220' })).toEqual([]);
    expect(background({})).toEqual([]);
    expect(background({ blur: 101 })).toEqual([
      'scene.background.blur: must be a number from 0 to 100',
    ]);
    expect(background({ dim: 1.1 })).toEqual([
      'scene.background.dim: must be a number from 0 to 1',
    ]);
    expect(background({ colour: 'blue' })).toEqual([
      'scene.background.colour: must be a colour #rrggbb',
    ]);
    expect(background({ glow: 1 })).toEqual([
      'scene.background.glow: is not a property of the background',
    ]);
    expect(problems(scenePack({ scene: { natural: 4200, background: 5 } }))).toEqual([
      'scene.background: must be { blur, dim, colour }',
    ]);
  });

  it('is on the whole frame: 1920 × 1080, scaled, at the origin', () => {
    const box = 'box: must be 1920 × 1080 and scale, the whole frame at the reference size';
    expect(problems(scenePack({ box: { width: 1280, height: 720, resize: 'scale' } }))).toEqual([
      box,
    ]);
    expect(problems(scenePack({ box: { width: 1920, height: 1080, resize: 'fill' } }))).toEqual([
      box,
    ]);
    // Each side on its own.
    for (const wrong of [
      { width: 1280, height: 1080, resize: 'scale' },
      { width: 1920, height: 720, resize: 'scale' },
    ]) {
      expect(problems(scenePack({ box: wrong }))).toEqual([box]);
    }
    expect(problems(scenePack({ place: { x: 0, y: 10 } }))).toEqual([
      'place: must be { x: 0, y: 0 } for a scene',
    ]);
    expect(problems(scenePack({ place: { x: 10, y: 0 } }))).toEqual([
      'place: must be { x: 0, y: 0 } for a scene',
    ]);
    // `resize` left out is `scale`.
    expect(problems(scenePack({ box: { width: 1920, height: 1080 } }))).toEqual([]);
  });
});

describe('the timing of a scene’s pack', () => {
  it('has the defaults of the cards where the pack says nothing', () => {
    expect(SCENE_DEFAULTS.in).toBe(CARD_IN_MS);
    expect(SCENE_DEFAULTS.out).toBe(CARD_OUT_MS);
    const timing = sceneTimingOf({ scene: { natural: 4200 }, root: [] });
    expect(timing).toEqual({
      natural: 4200,
      settle: 0,
      in: 500,
      out: 400,
      background: { blur: 28, dim: 0.7, colour: '#0c1220' },
    });
  });

  it('takes what the pack says, key by key', () => {
    const timing = sceneTimingOf({
      scene: { natural: 5000, settle: 3000, in: 0, out: 1000, background: { dim: 0.2 } },
      root: [],
    });
    expect(timing).toMatchObject({
      natural: 5000,
      settle: 3000,
      in: 0,
      out: 1000,
      background: { blur: 28, dim: 0.2, colour: '#0c1220' },
    });
  });

  it('works the settle out from the animations the scene starting runs', () => {
    const animation = (animations: Json[], children: Json[] = []): Json => ({
      type: 'group',
      animations,
      children,
    });
    const root = [
      animation(
        [{ keyframes: 'a', on: 'scene.enter', delay: 200, duration: 600 }],
        [
          animation([
            { keyframes: 'a', on: 'scene.enter', delay: 900, duration: 300, iterations: 2 },
          ]),
        ],
      ),
      // Not started by the scene starting, started by an expression, or never ending: no part.
      animation([{ keyframes: 'a', on: 'scene.exit', delay: 5000, duration: 5000 }]),
      animation([{ keyframes: 'a', on: 'scene.enter', duration: 'scene.length' }]),
      animation([{ keyframes: 'a', on: 'scene.enter', duration: 100, iterations: 'infinite' }]),
      animation([{ keyframes: 'a', while: 'true', duration: 9999 }]),
      { type: 'repeat', count: '3', item: animation([{ on: 'scene.enter', duration: 1700 }]) },
    ] as never[];
    expect(enterEnd({ root })).toBe(1700);
    expect(enterEnd({ root: root.slice(0, 1) })).toBe(1500);
    expect(enterEnd({ root: [] })).toBe(0);
    // Never later than the natural length.
    expect(sceneTimingOf({ scene: { natural: 1000 }, root }).settle).toBe(1000);
    expect(sceneTimingOf({ scene: { natural: 4200 }, root }).settle).toBe(1700);
    expect(sceneTimingOf({ scene: { natural: 4200, settle: 200 }, root }).settle).toBe(200);
  });
});

describe('the clock of a scene', () => {
  const timing = { natural: 4000, out: 400 };

  it('runs at the pack’s own rate for a clip as long as the natural length, or longer', () => {
    for (const length of [4000, 4001, 10_000]) {
      expect(sceneClock(timing, 1000, length)).toEqual({
        rate: 1,
        time: 1000,
        length,
        exitAt: length - 400,
      });
    }
  });

  it('runs faster by natural ÷ length for a shorter clip', () => {
    const clock = sceneClock(timing, 500, 2000);
    expect(clock.rate).toBe(2);
    expect(clock.time).toBe(1000);
    expect(clock.length).toBe(4000);
    // The exit is `out` before the end of the clip, in the pack's time.
    expect(clock.exitAt).toBe(((2000 - 400) * 4000) / 2000);
    const quick = sceneClock(timing, 100, 1000);
    expect(quick.rate).toBe(4);
    expect(quick.time).toBe(400);
  });

  it('is the pack’s time of the clip itself when the clip has no length', () => {
    for (const length of [0, -300]) {
      const clock = sceneClock(timing, 250, length);
      expect(clock.rate).toBe(1);
      expect(clock.time).toBe(250);
      expect(clock.length).toBe(length);
      expect(clock.exitAt).toBe(0);
    }
  });

  it('exits at the end of the clip when the card has no exit of its own', () => {
    expect(sceneClock({ natural: 4000, out: 0 }, 0, 3000).exitAt).toBe((3000 * 4000) / 3000);
    expect(sceneClock({ natural: 4000, out: 0 }, 0, 5000).exitAt).toBe(5000);
  });

  it('never exits before the scene starts, even when the exit is longer than the clip', () => {
    expect(sceneClock({ natural: 4000, out: 2000 }, 0, 1500).exitAt).toBe(0);
  });

  it('is the same for the same moment (nothing is kept between frames)', () => {
    expect(sceneClock(timing, 777, 2500)).toEqual(sceneClock(timing, 777, 2500));
  });
});
