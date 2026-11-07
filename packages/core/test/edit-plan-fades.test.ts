import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { PlanInput } from '../src/edit/frame-plan.ts';
import type { ElementType } from '../src/styles/element-types.ts';
import { element, gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind, planAt, ramp } from './edit-plan-fixtures.ts';

const ELEMENTS = new Map<string, { type: ElementType; asset: AssetRef | null }>([
  ['hud-score', { type: 'score', asset: null }],
  ['free-text', { type: 'text', asset: null }],
]);

/** A 10 s clip of gameplay from 2 s, a HUD element following its track, and a card before it. */
function faded(play: Partial<ReturnType<typeof gameplay>> = {}): PlanInput {
  return input(
    timeline({
      video: [
        videoTrack('main', [scene('card', 0, 2000), gameplay('g', 2000, 0, 10_000, play)]),
        videoTrack('hud', [element('h', 'hud-score', 2000, 10_000, { follows: 'main' })]),
      ],
    }),
    { elements: ELEMENTS },
  );
}

const opacityOf = (value: PlanInput, t: number, kind: 'play' | 'scene' = 'play') =>
  ofKind(layersAt(value, t), kind)[0]!.placement.opacity;

describe('framePlanAt: the fades of a clip', () => {
  it('multiplies the opacity of a video clip by its fade in', () => {
    const value = faded({ fadeInMs: 500 });
    expect(opacityOf(value, 2000)).toBe(0);
    expect(opacityOf(value, 2250)).toBe(0.5);
    expect(opacityOf(value, 2500)).toBe(1);
    expect(opacityOf(value, 6000)).toBe(1);
  });

  it('multiplies the opacity of a video clip by its fade out', () => {
    const value = faded({ fadeOutMs: 1000 });
    expect(opacityOf(value, 6000)).toBe(1);
    expect(opacityOf(value, 11_500)).toBe(0.5);
    expect(opacityOf(value, 11_900)).toBeCloseTo(0.1, 9);
  });

  it('multiplies it into the clip’s own opacity and its keys', () => {
    const value = faded({ fadeInMs: 1000 });
    const clip = value.timeline.video[0]!.clips[1]!;
    clip.transform.opacity = ramp([
      [0, 0.5],
      [10_000, 0.5],
    ]);
    expect(opacityOf(value, 2500)).toBe(0.25);
  });

  it('fades the cards, the failure effects and the elements as well', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [scene('card', 0, 4000, { fadeInMs: 1000, fadeOutMs: 2000 })]),
          videoTrack('free', [element('f', 'free-text', 0, 4000, { fadeInMs: 400 })]),
        ],
      }),
      { elements: ELEMENTS },
    );
    expect(opacityOf(value, 500, 'scene')).toBe(0.5);
    expect(opacityOf(value, 3000, 'scene')).toBe(0.5);
    expect(ofKind(layersAt(value, 200), 'element')[0]!.placement.opacity).toBe(0.5);
  });

  it('makes the HUD of the play it follows fade with the play', () => {
    const value = faded({ fadeInMs: 500, fadeOutMs: 1000 });
    const hud = (t: number) => {
      const element = ofKind(layersAt(value, t), 'element')[0]!;
      return element.data.kind === 'live' ? element.data.hud.opacity : Number.NaN;
    };
    expect(hud(2250)).toBe(0.5);
    expect(hud(6000)).toBe(1);
    expect(hud(11_500)).toBe(0.5);
  });

  it('keeps the HUD continuous across a crossfade when only the clip before it fades out', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000, { fadeOutMs: 1000 }),
            gameplay('b', 10_000, 20_000, 30_000, {
              transitionIn: {
                kind: 'crossfade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
          ]),
          videoTrack('hud', [element('h', 'hud-score', 0, 20_000, { follows: 'main' })]),
        ],
      }),
      { elements: ELEMENTS },
    );
    const hud = (t: number): number => {
      const layer = ofKind(layersAt(value, t), 'element')[0]!;
      return layer.data.kind === 'live' ? layer.data.hud.opacity : Number.NaN;
    };
    // The fade of the clip before carries on into the window and gives way to the clip after
    // (which has none): no jump anywhere, and no collapse to 0 inside the window.
    let previous = hud(9000);
    for (let t = 9001; t <= 11_000; t++) {
      const now = hud(t);
      expect(Math.abs(now - previous), String(t)).toBeLessThan(0.01);
      previous = now;
    }
    expect(hud(9400)).toBeCloseTo(0.6, 9);
    expect(hud(10_000)).toBeCloseTo(0.5, 9);
    for (const t of [9500, 9700, 9999, 10_000, 10_200, 10_499]) {
      expect(hud(t), String(t)).toBeGreaterThanOrEqual(0.4);
    }
    expect(hud(10_500)).toBe(1);
    expect(hud(12_000)).toBe(1);
  });

  it('makes an element that follows a card fade with the card, and with its own fade as well', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [scene('card', 0, 4000, { fadeInMs: 1000 })]),
          videoTrack('free', [
            element('f', 'hud-score', 0, 4000, { follows: 'main', fadeInMs: 500 }),
          ]),
        ],
      }),
      { elements: ELEMENTS },
    );
    expect(ofKind(layersAt(value, 250), 'element')[0]!.placement.opacity).toBe(0.25 * 0.5);
    expect(ofKind(layersAt(value, 2000), 'element')[0]!.placement.opacity).toBe(1);
  });

  it('keeps the factor between 0 and 1 for a clip drawn past its ends in a crossfade', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000, { fadeOutMs: 1000 }),
            gameplay('b', 10_000, 20_000, 30_000, {
              transitionIn: {
                kind: 'crossfade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
              fadeInMs: 1000,
            }),
          ]),
        ],
      }),
    );
    for (const t of [9500, 9999, 10_000, 10_400]) {
      for (const layer of ofKind(layersAt(value, t), 'play')) {
        expect(layer.placement.opacity).toBeGreaterThanOrEqual(0);
        expect(layer.placement.opacity).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is exactly the plan without fades when no clip has any', () => {
    const plain = faded();
    const zero = structuredClone(plain);
    for (const track of zero.timeline.video) {
      for (const clip of track.clips) Object.assign(clip, { fadeInMs: 0, fadeOutMs: 0 });
    }
    for (const t of [0, 1000, 2000, 2001.5, 6000, 11_999, 12_000]) {
      expect(planAt(zero, t)).toStrictEqual(planAt(plain, t));
    }
  });

  it('gives the same plan again for the same time (the preview and the export agree)', () => {
    const value = faded({ fadeInMs: 500, fadeOutMs: 700 });
    for (const t of [2100, 2333.3, 11_500]) {
      expect(planAt(value, t)).toStrictEqual(planAt(structuredClone(value), t));
    }
  });

  it('does not change a timeline it was given', () => {
    const value: EditTimeline = faded({ fadeInMs: 500 }).timeline;
    const before = JSON.stringify(value);
    planAt(input(value, { elements: ELEMENTS }), 2100);
    expect(JSON.stringify(value)).toBe(before);
  });
});

describe('framePlanAt: the fade to black of a range', () => {
  const range = (start: number, end: number, fadeMs: number): PlanInput => ({
    ...faded(),
    range: { start, end, fadeMs },
  });

  it('is 0 without a range, and with a range that does not fade', () => {
    expect(planAt(faded(), 3000).fadeToBlack).toBe(0);
    expect(planAt(range(2000, 8000, 0), 2000).fadeToBlack).toBe(0);
  });

  it('is full black at the range’s start, clear after the fade, and black again towards its end', () => {
    const value = range(2000, 8000, 1000);
    expect(planAt(value, 2000).fadeToBlack).toBe(1);
    expect(planAt(value, 2500).fadeToBlack).toBe(0.5);
    expect(planAt(value, 3000).fadeToBlack).toBe(0);
    expect(planAt(value, 5000).fadeToBlack).toBe(0);
    expect(planAt(value, 7500).fadeToBlack).toBe(0.5);
    expect(planAt(value, 8000).fadeToBlack).toBe(1);
  });

  it('lasts at most half the range for each fade', () => {
    const value = range(2000, 3500, 1000);
    expect(planAt(value, 2375).fadeToBlack).toBe(0.5);
    expect(planAt(value, 2750).fadeToBlack).toBe(0);
    expect(planAt(value, 3125).fadeToBlack).toBe(0.5);
  });

  it('cuts a range that reaches past the video to the video, as the sound’s range is', () => {
    // The video lasts 12 s; the range was written to end at 100 s.
    const value = range(2000, 100_000, 1000);
    expect(planAt(value, 11_500).fadeToBlack).toBe(0.5);
    expect(planAt(value, 11_999).fadeToBlack).toBeCloseTo(0.999, 9);
    expect(planAt(value, 6000).fadeToBlack).toBe(0);
    // A range that starts before the video starts there.
    expect(planAt(range(-5000, 6000, 1000), 0).fadeToBlack).toBe(1);
    expect(planAt(range(-5000, 6000, 1000), 500).fadeToBlack).toBe(0.5);
  });

  it('leaves the layers as they are', () => {
    const plain = planAt(faded(), 2400);
    const black = planAt(range(2000, 8000, 1000), 2400);
    expect(black.layers).toStrictEqual(plain.layers);
    expect(black.fadeToBlack).toBeGreaterThan(0);
  });
});
