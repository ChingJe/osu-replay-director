/**
 * The application's own HUD widgets: which show by default, where they
 * are, and what each shows for a state (texts, lit keys, the marks of the
 * hit error bar), plus the formats of their numbers and the values the
 * playback hands them from the play's records.
 */
import { Graphics, Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_ELEMENTS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  ELEMENT_TYPE_INFO,
  NO_KEYS,
  defaultSkinIni,
  toFrameRect,
} from '@ord/core';
import type { KeyRecord, PlayRecord } from '@ord/core';
import { applyHudRecords, createHudRecords } from '../src/playback/hud-records.ts';
import { Hud, defaultVideoLook } from '../src/render/hud/hud.ts';
import { placeInBox } from '../src/render/hud/placement.ts';
import { HUD_STYLE_IDS } from '../src/render/hud/hud-styles.ts';
import {
  WidgetCombo,
  formatWidgetAccuracy,
  formatWidgetScore,
} from '../src/render/hud/widget-counters.ts';
import { HIT_ERROR_FADE_MS, MAX_HIT_ERROR_MARKS } from '../src/render/hud/hit-error-scale.ts';
import { HitErrorBar, formatUnstableRate } from '../src/render/hud/widget-hit-error.ts';
import { GameHitError, HIT_ERROR_GAME_SIZE } from '../src/render/hud/widget-hit-error-game.ts';
import { JudgementCounts } from '../src/render/hud/widget-judgements.ts';
import { KeyOverlay } from '../src/render/hud/widget-keys.ts';
import { JUDGEMENT_COLOURS, widgetColours } from '../src/render/hud/widget.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import tokensCss from '../src/ui/tokens.css?raw';

const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const COLOURS = widgetColours(CLASSIC_THEME);

/** The application's widgets of the default layout, with their boxes and visibility. */
const WIDGETS = BUILTIN_ELEMENTS.filter((element) => element.rect !== null);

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

/** Every text a widget shows, top to bottom in its tree. */
function texts(container: Container): string[] {
  const found: string[] = [];
  const walk = (node: Container) => {
    if (node instanceof Text) found.push(node.text);
    for (const child of node.children) walk(child);
  };
  walk(container);
  return found;
}

function textNodes(container: Container): Text[] {
  const found: Text[] = [];
  const walk = (node: Container) => {
    if (node instanceof Text) found.push(node);
    for (const child of node.children) walk(child);
  };
  walk(container);
  return found;
}

describe('the HUD widgets by default', () => {
  const textures = {
    image: () => null,
    animation: () => [],
    frameDuration: () => 1000,
    font: () => new Map(),
  } as unknown as SkinTextures;

  it("shows the key overlay, the hit error bar and the judgement counts, not the widgets' score, accuracy and combo", () => {
    const hud = new Hud(textures, defaultSkinIni(), WINDOWS);
    // The widgets are stacked after the skin's elements, in this order, the information widgets
    // after them.
    // Each element is held by a container the layout places; it shows or hides itself.
    const children = hud.container.children;
    const widgets = children.slice(-14, -8).map((child) => child.children[0]!.visible);
    expect(widgets).toEqual([true, true, true, false, false, false]);
    expect(WIDGETS.slice(0, 6).map((element) => element.id)).toEqual([
      'keys',
      'hitError',
      'judgements',
      'score',
      'accuracy',
      'combo',
    ]);
  });

  it("draws every style of core's built-in elements but the playfield's", () => {
    for (const element of BUILTIN_ELEMENTS) {
      if (element.type === 'playfield') continue;
      expect(HUD_STYLE_IDS).toContain(element.styleId);
    }
    // And every element style core has (the scenes are drawn by the scene views).
    const elementStyles = BUILTIN_STYLES.styles.filter(
      (style) =>
        style.type !== 'playfield' &&
        !style.id.includes('Card.') &&
        !style.id.startsWith('builtin:results.'),
    );
    expect([...HUD_STYLE_IDS].sort()).toEqual(elementStyles.map((style) => style.id).sort());
  });

  it("are placed at the layout editor's default positions, scaled with the frame", () => {
    const hud = new Hud(textures, defaultSkinIni(), WINDOWS);
    hud.layout(FULL_HD);
    const keys = hud.container.children.at(-14)!;
    expect([keys.x, keys.y, keys.scale.x]).toEqual([1832, 380, 1]);
    hud.layout({ frame: computeLayout(1280, 720), resolution: 2 });
    expect(keys.x).toBeCloseTo((1832 * 1280) / 1920, 9);
    expect(keys.y).toBeCloseTo(380 * (720 / 1080), 9);
    expect(keys.scale.x).toBeCloseTo(720 / 1080, 9);
    // Text is drawn for the size it is shown at.
    expect(textNodes(keys)[0]!.resolution).toBeCloseTo((2 * 720) / 1080, 9);
  });

  it("places an element drawn by a style pack in its rectangle, as a widget's: where and how big", () => {
    const base = defaultVideoLook();
    for (const rect of [
      { x: 24, y: 24, width: 460, height: 14 },
      { x: 300, y: 200, width: 700, height: 28 },
      { x: 40, y: 500, width: 230, height: 70 },
    ]) {
      const elements = base.layout.elements.map((element) =>
        element.id === 'health'
          ? { ...element, styleId: 'builtin:health.classic', visible: true, rect }
          : element,
      );
      const look = { ...base, layout: { ...base.layout, elements } };
      const hud = new Hud(textures, defaultSkinIni(), WINDOWS, look);
      hud.layout(FULL_HD);
      const expected = placeInBox(
        { frameWidth: 1920, frameHeight: 1080, rect, anchor: 'auto', rotation: 0 },
        { width: 460, height: 14 },
        ELEMENT_TYPE_INFO.health.sizing === 'uniform',
      );
      const placed = hud.container.children.filter(
        (child) =>
          child.x === expected.x &&
          child.y === expected.y &&
          child.scale.x === expected.scaleX &&
          child.scale.y === expected.scaleY,
      );
      expect(placed, JSON.stringify(rect)).toHaveLength(1);
      expect(hud.boxes(FULL_HD.frame).get('health')).toEqual(rect);
    }
  });

  it('keep their distance from the nearest edge or the centre on a frame of another shape', () => {
    const rectOf = (id: string) => WIDGETS.find((element) => element.id === id)!.rect!;
    // 4:3 at 1440x1080: the same scale, 480 pixels narrower.
    expect(toFrameRect(rectOf('keys'), 1440, 1080).x).toBe(1832 - 480);
    expect(toFrameRect(rectOf('hitError'), 1440, 1080).x).toBe(625 - 240);
    expect(toFrameRect(rectOf('combo'), 1440, 1080).x).toBe(24);
    // Every default widget stays inside the frame.
    for (const { rect } of WIDGETS) {
      if (rect === null) continue;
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

describe('the key overlay', () => {
  it('fills a held key and shows the labels and counts', () => {
    const keys = new KeyOverlay(COLOURS, { counts: true });
    keys.update(STATE);
    expect(texts(keys.display)).toEqual(['K1', '3', 'K2', '2']);
    const [root] = keys.display.children;
    const lit = (index: number) => (root!.children[index * 3] as Container).children[1]!.visible;
    expect([lit(0), lit(1)]).toEqual([true, false]);
    const [k1, , k2] = textNodes(keys.display);
    expect(k1!.tint).toBe(0x0b1220);
    expect(k2!.tint).toBe(0xffffff);
    keys.update({
      ...STATE,
      keys: {
        ...NO_KEYS,
        labels: ['M1', 'M2'],
        down: [false, true],
        counts: [3, 3],
        pressed: [true, true],
      },
    });
    expect(texts(keys.display)).toEqual(['M1', '3', 'M2', '3']);
    expect([lit(0), lit(1)]).toEqual([false, true]);
  });

  it('leaves out the counts when asked to', () => {
    const keys = new KeyOverlay(COLOURS, { counts: false });
    keys.update(STATE);
    expect(texts(keys.display)).toEqual(['K1', 'K2']);
  });
});

describe('the hit error bar', () => {
  const marks = (bar: HitErrorBar) =>
    bar.display.children[0]!.children.filter(
      (child): child is Graphics => child instanceof Graphics,
    ).slice(1);

  it('shows the unstable rate with two decimals, 0.00 before the first hit', () => {
    expect(formatUnstableRate(null)).toBe('UR 0.00');
    expect(formatUnstableRate(81.6497)).toBe('UR 81.65');
    const bar = new HitErrorBar(COLOURS, WINDOWS, { ur: true });
    bar.update(STATE);
    expect(texts(bar.display)).toEqual(['UR 81.65']);
    const hidden = new HitErrorBar(COLOURS, WINDOWS, { ur: false });
    hidden.update(STATE);
    expect(texts(hidden.display)).toEqual([]);
  });

  it('puts a mark at its error, the 50 window at either end, in its colour, fading', () => {
    const bar = new HitErrorBar(COLOURS, WINDOWS, { ur: true });
    bar.update({
      ...STATE,
      hitError: {
        unstableRate: 1,
        marks: [
          { offset: 0, result: 300, fade: 0 },
          { offset: -59.75, result: 100, fade: 0.5 },
          { offset: 500, result: 50, fade: 0.9 },
        ],
        average: 0,
      },
    });
    const views = marks(bar);
    expect(views).toHaveLength(MAX_HIT_ERROR_MARKS);
    // The oldest first, under the newer ones.
    const shown = views.filter((view) => view.visible);
    expect(shown.map((view) => view.x)).toEqual([400, 100, 200]);
    expect(shown.map((view) => view.tint)).toEqual([
      JUDGEMENT_COLOURS[50],
      JUDGEMENT_COLOURS[100],
      JUDGEMENT_COLOURS[300],
    ]);
    expect(shown[0]!.alpha).toBeCloseTo(0.095, 9);
    expect(shown[1]!.alpha).toBeCloseTo(0.475, 9);
    expect(shown[2]!.alpha).toBeCloseTo(0.95, 9);
  });

  it('shows at most the marks it has views for: the latest', () => {
    const bar = new HitErrorBar(COLOURS, WINDOWS, { ur: true });
    const many = Array.from({ length: MAX_HIT_ERROR_MARKS + 10 }, (_, index) => ({
      offset: index,
      result: 300 as const,
      fade: 0,
    }));
    bar.update({ ...STATE, hitError: { unstableRate: 1, marks: many, average: 0 } });
    const shown = marks(bar).filter((view) => view.visible);
    expect(shown).toHaveLength(MAX_HIT_ERROR_MARKS);
    // The latest (offset 0) on top.
    expect(shown.at(-1)!.x).toBe(200);
    bar.update({ ...STATE, hitError: { unstableRate: 1, marks: [], average: 0 } });
    expect(marks(bar).some((view) => view.visible)).toBe(false);
  });
});

describe("the game's hit error meter", () => {
  // Backing, the three bands (50 first), the zero line, the marks, the arrow.
  const parts = (meter: GameHitError) =>
    meter.display.children[0]!.children.filter(
      (child): child is Graphics => child instanceof Graphics,
    );
  const bandsOf = (meter: GameHitError) => parts(meter).slice(1, 4);

  it('is as wide as the 50 window at 2.25 pixels a millisecond', () => {
    const meter = new GameHitError(COLOURS, WINDOWS, { ur: false });
    meter.update(STATE);
    expect(texts(meter.display)).toEqual([]);
    const [backing] = parts(meter);
    expect(backing!.width).toBeCloseTo(2.25 * WINDOWS.hit50, 6);
    const [fifty, hundred, great] = bandsOf(meter);
    expect(fifty!.width / great!.width).toBeCloseTo(WINDOWS.hit50 / WINDOWS.hit300, 6);
    expect(hundred!.width / great!.width).toBeCloseTo(WINDOWS.hit100 / WINDOWS.hit300, 6);
  });

  it('fits the box the built-in element has by default', () => {
    const { rect } = BUILTIN_ELEMENTS.find(
      (element) => element.styleId === 'builtin:hitError.game',
    )!;
    expect(rect).toMatchObject(HIT_ERROR_GAME_SIZE);
  });

  it("takes the colours of the play's client", () => {
    const meter = new GameHitError(COLOURS, WINDOWS, { ur: false });
    meter.update({ ...STATE, client: 'stable' });
    expect(bandsOf(meter).map((band) => band.tint)).toEqual([0xd8ac45, 0x55e112, 0x31bae6]);
    meter.update({ ...STATE, client: 'lazer' });
    expect(bandsOf(meter).map((band) => band.tint)).toEqual([0xffcc22, 0x88b300, 0x66ccff]);
  });

  it("draws the zero line as wide as the play's client does", () => {
    const meter = new GameHitError(COLOURS, WINDOWS, { ur: false });
    const line = parts(meter)[4]!;
    meter.update({ ...STATE, client: 'stable' });
    expect(line.width).toBeCloseTo(1.5 * (1080 / 768), 6);
    meter.update({ ...STATE, client: 'lazer' });
    expect(line.width).toBeCloseTo(1.5 * 2.25, 6);
    expect(line.x).toBe(HIT_ERROR_GAME_SIZE.width / 2);
  });

  it('puts a mark at its error, fading from 0.4 to nothing, and the arrow at the average', () => {
    const meter = new GameHitError(COLOURS, WINDOWS, { ur: false });
    meter.update({
      ...STATE,
      hitError: {
        unstableRate: null,
        marks: [
          { offset: WINDOWS.hit50 / 2, result: 100, fade: 0.5 },
          { offset: 0, result: 300, fade: 0 },
        ],
        average: -WINDOWS.hit50 / 2,
      },
    });
    const all = parts(meter);
    const shown = all.slice(5, -1).filter((view) => view.visible);
    const centre = HIT_ERROR_GAME_SIZE.width / 2;
    const half = (2.25 * WINDOWS.hit50) / 2;
    // The oldest first.
    expect(shown.map((view) => view.x)).toEqual([centre, centre + half / 2]);
    expect(shown.map((view) => view.alpha)).toEqual([0.4, 0.2]);
    expect(shown.map((view) => view.blendMode)).toEqual(['add', 'add']);
    expect(all.at(-1)!.x).toBeCloseTo(centre - half / 2, 6);
  });
});

describe('the judgement counts', () => {
  it('lists the 300s, 100s, 50s and misses', () => {
    const counts = new JudgementCounts(COLOURS);
    counts.update(STATE);
    expect(texts(counts.display)).toEqual(['300', '40', '100', '3', '50', '1', 'Miss', '2']);
  });
});

describe("the widgets' score, accuracy and combo", () => {
  it('shows the score with eight digits', () => {
    expect(formatWidgetScore(0)).toBe('00000000');
    expect(formatWidgetScore(123456)).toBe('00123456');
    expect(formatWidgetScore(1_000_000)).toBe('01000000');
    expect(formatWidgetScore(123_456_789)).toBe('123456789');
  });

  it('writes the accuracy with two decimals as the play’s client does', () => {
    expect(formatWidgetAccuracy(1, 'lazer')).toBe('100.00%');
    expect(formatWidgetAccuracy(0.99999, 'lazer')).toBe('99.99%');
    expect(formatWidgetAccuracy(0.98765, 'lazer')).toBe('98.76%');
    expect(formatWidgetAccuracy(0.98765, 'stable')).toBe('98.77%');
    expect(formatWidgetAccuracy(0.29, 'lazer')).toBe('29.00%');
    expect(formatWidgetAccuracy(0, 'stable')).toBe('0.00%');
  });

  it('puts the x of the combo after its digits', () => {
    const combo = new WidgetCombo(COLOURS);
    combo.update(STATE);
    expect(texts(combo.display)).toEqual(['COMBO', '12', 'x']);
    const suffix = textNodes(combo.display)[2]!;
    const twoDigits = suffix.x;
    combo.update({ ...STATE, combo: 1234 });
    expect(suffix.x).toBeCloseTo(twoDigits * 2, 9);
  });
});

describe('the values handed to the widgets', () => {
  const keys: KeyRecord = { presses: [[], []], other: [[], []], labels: ['M1', 'M2'] };
  const play = (clockRate: number): PlayRecord => ({
    hits: [
      { time: 1000, offset: -10, result: 300 },
      { time: 2000, offset: 40, result: 100 },
    ],
    unstableRates: [0, 250],
    averages: [-2, 6.4],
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
      // 4000 ms after the second hit the arrow has reached the average of the errors.
      average: 6.4,
    });
    expect(hud.judgements).toEqual({ count300: 1, count100: 1, count50: 0, countMiss: 0 });
    expect(hud.keys).toEqual({ ...NO_KEYS, labels: ['M1', 'M2'] });
    // At 1.5 times the speed, 15 seconds of beatmap time.
    applyHudRecords(createHudRecords(play(1.5), keys), 10_000, hud);
    expect(hud.hitError.marks.map((mark) => mark.fade)).toEqual([8000 / 15_000, 9000 / 15_000]);
  });
});

describe('the judgement colours', () => {
  it("are the design system's --color-judge-* tokens", () => {
    // The HUD draws with Pixi, which cannot read CSS variables, so the values live twice.
    const token = (name: string): number => {
      const match = new RegExp(`--color-judge-${name}:\\s*#([0-9a-f]{6});`, 'i').exec(tokensCss);
      if (!match) throw new Error(`--color-judge-${name} not found in tokens.css`);
      return Number.parseInt(match[1]!, 16);
    };
    expect(JUDGEMENT_COLOURS).toEqual({
      300: token('300'),
      100: token('100'),
      50: token('50'),
      miss: token('miss'),
    });
  });
});
