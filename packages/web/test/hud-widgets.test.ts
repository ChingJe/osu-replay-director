/**
 * The application's own HUD widgets: which show by default, where they
 * are, and what each shows for a state, plus the formats of their numbers and the values the
 * playback hands them from the play's records.
 */
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_THEME,
  BUILTIN_STYLES,
  ELEMENT_TYPE_INFO,
  NO_KEYS,
  defaultSkinIni,
  toFrameRect,
} from '@ord/core';
import type { KeyRecord, PlayRecord } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import { recordHitBins } from '../../core/src/hud/hit-bins.ts';
import { applyHudRecords, createHudRecords } from '../src/playback/hud-records.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { placeInBox } from '../src/render/hud/placement.ts';
import { HUD_STYLE_IDS } from '../src/render/hud/hud-styles.ts';
import { HIT_ERROR_FADE_MS } from '../src/render/hud/hit-error-timing.ts';
import { widgetColours } from '../src/render/hud/widget.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { soloLookOf } from './hud-look.ts';
import { newTimeline } from './project-fixtures.ts';
import tokensCss from '../src/ui/tokens.css?raw';

const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };

/** The clips of the default look that have a box of their own. */
const WIDGETS = elementClipsOf(newTimeline()).filter((clip) => clip.transform.rect !== null);

const STATE: HudState = {
  score: 123456,
  combo: 12,
  accuracy: 0.98765,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: {
    ...NO_KEYS,
    labels: ['K1', 'K2'],
    down: [true, false],
    counts: [3, 2],
    pressed: [true, true],
  },
  hitError: { unstableRate: 81.649, marks: [], average: 0 },
  judgements: { count300: 40, count100: 3, count50: 1, countMiss: 2 },
};

describe('the HUD widgets by default', () => {
  const textures = {
    image: () => null,
    animation: () => [],
    frameDuration: () => 1000,
    font: () => new Map(),
  } as unknown as SkinTextures;

  it('draws every style core has for the elements of the video', () => {
    // Every element style core has (the scenes are drawn by the scene views).
    const elementStyles = BUILTIN_STYLES.styles.filter(
      (style) =>
        style.type !== 'playfield' &&
        !style.id.includes('Card.') &&
        !style.id.startsWith('builtin:results.'),
    );
    expect([...HUD_STYLE_IDS].sort()).toEqual(elementStyles.map((style) => style.id).sort());
    // The styles of the default look's clips are among them.
    for (const clip of WIDGETS) expect(HUD_STYLE_IDS).toContain(clip.styleId);
  });

  it("are placed at the default look's positions, scaled with the frame", () => {
    const hud = new Hud(textures, defaultSkinIni(), WINDOWS, soloLookOf(['keys']));
    hud.layout(FULL_HD);
    hud.update(STATE, 0);
    const keys = hud.stack.over.children[0]!;
    expect([keys.x, keys.y, keys.scale.x]).toEqual([1832, 380, 1]);
    hud.layout({ frame: computeLayout(1280, 720), resolution: 2 });
    hud.update(STATE, 1);
    expect(keys.x).toBeCloseTo((1832 * 1280) / 1920, 9);
    expect(keys.y).toBeCloseTo(380 * (720 / 1080), 9);
    expect(keys.scale.x).toBeCloseTo(720 / 1080, 9);
  });

  it("places an element drawn by a style pack in its rectangle, as a widget's: where and how big", () => {
    for (const rect of [
      { x: 24, y: 24, width: 460, height: 14 },
      { x: 300, y: 200, width: 700, height: 28 },
      { x: 40, y: 500, width: 230, height: 70 },
    ]) {
      const look = soloLookOf(['health'], {
        health: { styleId: 'builtin:health.classic', options: {}, rect },
      });
      const hud = new Hud(textures, defaultSkinIni(), WINDOWS, look);
      hud.layout(FULL_HD);
      hud.update(STATE, 0);
      const expected = placeInBox(
        { frameWidth: 1920, frameHeight: 1080, rect, anchor: 'auto', rotation: 0 },
        { width: 460, height: 14 },
        ELEMENT_TYPE_INFO.health.sizing === 'uniform',
      );
      const placed = hud.stack.over.children.filter(
        (child) =>
          child.x === expected.x &&
          child.y === expected.y &&
          child.scale.x === expected.scaleX &&
          child.scale.y === expected.scaleY,
      );
      expect(placed, JSON.stringify(rect)).toHaveLength(1);
      expect(hud.drawn(FULL_HD.frame)[0]!.box).toEqual(rect);
    }
  });

  it('keep their distance from the nearest edge or the centre on a frame of another shape', () => {
    const rectOf = (type: string) => WIDGETS.find((clip) => clip.type === type)!.transform.rect!;
    // 4:3 at 1440x1080: the same scale, 480 pixels narrower.
    expect(toFrameRect(rectOf('keys'), 1440, 1080).x).toBe(1832 - 480);
    expect(toFrameRect(rectOf('hitError'), 1440, 1080).x).toBe(625 - 240);
    expect(toFrameRect(rectOf('leaderboard'), 1440, 1080).x).toBe(24);
    // Every default widget stays inside the frame.
    for (const { transform } of WIDGETS) {
      const rect = transform.rect!;
      for (const [width, height] of [
        [1440, 1080],
        [2560, 1080],
        [1080, 1080],
      ] as const) {
        const scale = height / 1080;
        const { x } = toFrameRect(rect, width, height);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + rect.width * scale).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('the values handed to the widgets', () => {
  const keys: KeyRecord = { presses: [[], []], other: [[], []], used: [], labels: ['M1', 'M2'] };
  const play = (clockRate: number): PlayRecord => ({
    hits: [
      { time: 1000, offset: -10, result: 300 },
      { time: 2000, offset: 40, result: 100 },
    ],
    unstableRates: [0, 250],
    averages: [-2, 6.4],
    hitBins: recordHitBins(
      [
        { time: 1000, offset: -10, result: 300 },
        { time: 2000, offset: 40, result: 100 },
      ],
      { hit300: 40, hit100: 80, hit50: 120 },
    ),
    counts: [
      { time: 1000, counts: { count300: 1, count100: 0, count50: 0, countMiss: 0 } },
      { time: 2000, counts: { count300: 1, count100: 1, count50: 0, countMiss: 0 } },
    ],
    scores: [],
    combos: [],
    health: [],
    initialHealth: 1,
    accuracy: [],
    initialAccuracy: 1,
    clockRate,
    client: 'stable',
    endTime: 2000,
  });

  it('fades the marks over 10 seconds of real time', () => {
    const hud = { ...STATE };
    applyHudRecords(createHudRecords(play(1), keys), 6000, hud);
    expect(hud.hitError).toEqual({
      unstableRate: 250,
      marks: [
        { offset: 40, result: 100, fade: 4000 / HIT_ERROR_FADE_MS },
        { offset: -10, result: 300, fade: 5000 / HIT_ERROR_FADE_MS },
      ],
      // The two hits in their bins of the 120 ms window, none of them fresh any more.
      bins: expect.any(Array),
      // 4000 ms after the second hit the arrow has reached the average of the errors.
      average: 6.4,
    });
    expect(hud.hitError.bins!.flatMap((bin, index) => (bin.count > 0 ? [index] : []))).toEqual([
      9, 14,
    ]);
    expect(hud.hitError.bins!.every((bin) => bin.lit === 0)).toBe(true);
    expect(hud.judgements).toEqual({ count300: 1, count100: 1, count50: 0, countMiss: 0 });
    expect(hud.keys).toEqual({ ...NO_KEYS, labels: ['M1', 'M2'] });
    // At 1.5 times the speed, 15 seconds of beatmap time.
    applyHudRecords(createHudRecords(play(1.5), keys), 10_000, hud);
    expect(hud.hitError.marks.map((mark) => mark.fade)).toEqual([8000 / 15_000, 9000 / 15_000]);
    // The offsets are beatmap ms at any speed, as the windows are.
    expect(hud.hitError.marks.map((mark) => mark.offset)).toEqual([40, -10]);
  });
});

describe('the judgement colours', () => {
  it("are the design system's --color-judge-* tokens", () => {
    // The HUD draws with Pixi, which cannot read CSS variables, so the values live twice. The
    // video does not follow the mode: they are the dark values of the tokens.
    const token = (name: string): number => {
      const match = new RegExp(
        `--color-judge-${name}:\\s*light-dark\\(\\s*#[0-9a-f]{6},\\s*#([0-9a-f]{6})\\);`,
        'i',
      ).exec(tokensCss);
      if (!match) throw new Error(`--color-judge-${name} not found in tokens.css`);
      return Number.parseInt(match[1]!, 16);
    };
    expect(widgetColours(CLASSIC_THEME).judgement).toEqual({
      300: token('300'),
      100: token('100'),
      50: token('50'),
      miss: token('miss'),
    });
  });
});
