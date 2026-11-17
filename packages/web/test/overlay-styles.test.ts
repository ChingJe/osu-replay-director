/**
 * The flat overlay styles (small texts, info boxes, the UR box, the key trail, the leaderboard
 * rows and cards, the strain area, the map info bar): the key trail's bars as a pure function of
 * the time and the presses, the numbers they write, the theme's colours, and that every style
 * draws without the play's widget values, a leaderboard, a layout preset or the key history (offline,
 * no osu! API, no helper) without throwing.
 */
import { NO_KEYS } from '@ord/core';
import { Text } from 'pixi.js';
import type { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  applyBuiltinLayoutPreset,
  defaultLayout,
  defaultOptions,
  defaultSkinIni,
} from '@ord/core';
import type {
  ComponentTheme,
  KeyPress,
  LeaderboardRow,
  PlacedElement,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import { Hud } from '../src/render/hud/hud.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { boxOnStyleChange, resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { formatPpDecimals } from '../src/render/hud/info-format.ts';
import { MIN_BAR_WIDTH, trailBarsAt, trailPixelsPerMs } from '../src/render/hud/key-trail.ts';
import { mixColour, optionColour, panelLook, placeholderTone } from '../src/render/hud/panel.ts';
import { cardOffsets } from '../src/render/hud/widget-board-cards.ts';
import { boardValue } from '../src/render/hud/board-value.ts';
import { formatRank } from '../src/render/hud/widget-map-info.ts';
import { curveUpTo, skillCurves } from '../src/render/hud/widget-strain-area.ts';
import { formatUrValue } from '../src/render/hud/widget-ur-box.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';

fakeTextMeasuring();

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;

const PRESSES: KeyPress[] = [
  { down: 1000, up: 1100, count: 1 },
  { down: 1500, up: 1500, count: 2 },
  { down: 2000, up: 2600, count: 3 },
  { down: 3000, up: Number.POSITIVE_INFINITY, count: 4 },
];

describe('the key trail', () => {
  const lane = { width: 300, pixelsPerMs: 0.5, fade: 0 };

  it('drifts each press left from the right edge, as long as it was held', () => {
    // At 2300 the third press is held: a bar from 300 ms ago up to now.
    // The earlier presses are more than 300 px (600 ms) away: gone.
    expect(trailBarsAt(PRESSES, 2300, lane)).toEqual([{ x: 150, width: 150, alpha: 1 }]);
    // The tap at 1500 has no length: the narrowest bar.
    expect(trailBarsAt(PRESSES, 1600, lane)).toEqual([
      { x: 0, width: 50, alpha: 1 },
      { x: 250 - MIN_BAR_WIDTH, width: MIN_BAR_WIDTH, alpha: 1 },
    ]);
    // Released at 2600: at 2700 it has drifted 50 px.
    expect(trailBarsAt(PRESSES, 2700, lane)).toEqual([{ x: 0, width: 250, alpha: 1 }]);
    // Nothing before the first press, nothing once every press has left the lane.
    expect(trailBarsAt(PRESSES, 900, lane)).toEqual([]);
    expect(trailBarsAt(PRESSES.slice(0, 3), 3300, lane)).toEqual([]);
  });

  it('cuts a bar at the left edge and keeps a held key to the right edge', () => {
    const bars = trailBarsAt(PRESSES, 4000, lane);
    expect(bars).toEqual([{ x: 0, width: 300, alpha: 1 }]);
  });

  it('fades bars with their distance from now', () => {
    const [held] = trailBarsAt(PRESSES, 2300, { ...lane, fade: 0.6 });
    expect(held!.alpha).toBe(1);
    const [drifted] = trailBarsAt(PRESSES, 2700, { ...lane, fade: 0.6 });
    expect(drifted!.alpha).toBeCloseTo(1 - 0.6 * (50 / 300), 9);
  });

  it('is the same at a time however it was reached', () => {
    const times = [2300, 1200, 4000, 2600, 1501, 3100];
    const fresh = times.map((time) => trailBarsAt(PRESSES, time, lane));
    const shuffled = [...times].reverse().map((time) => trailBarsAt(PRESSES, time, lane));
    expect(shuffled.reverse()).toEqual(fresh);
  });

  it('drifts at the speed of real time whatever the mods', () => {
    expect(trailPixelsPerMs(600, 1)).toBeCloseTo(0.6, 12);
    // DT: 1.5 beatmap ms per real ms.
    expect(trailPixelsPerMs(600, 1.5)).toBeCloseTo(0.4, 12);
    expect(trailPixelsPerMs(600, 0)).toBeCloseTo(0.6, 12);
    expect(trailBarsAt(PRESSES, 2000, { ...lane, pixelsPerMs: 0 })).toEqual([]);
  });
});

describe('the overlay numbers', () => {
  it('write pp with decimals cut, ranks, the UR and board values', () => {
    expect(formatPpDecimals(1234.56, 0)).toBe('1,235');
    expect(formatPpDecimals(1234.56, 1)).toBe('1,234.5');
    expect(formatPpDecimals(99.999, 2)).toBe('99.99');
    expect(formatPpDecimals(null, 2)).toBe('—');
    expect(formatPpDecimals(-3.4, 0)).toBe('0');
    expect(formatPpDecimals(-3.4, 1)).toBe('0.0');
    expect(formatRank(1284)).toBe('#1,284');
    expect(formatRank(null)).toBe('—');
    expect(formatRank(undefined)).toBe('—');
    expect(formatUrValue(null)).toBe('—');
    expect(formatUrValue(84.2)).toBe('84.20');
    const row = { pp: 612.4, score: 6_412_830 } as LeaderboardRow;
    expect(boardValue(row, 'pp')).toBe('612');
    expect(boardValue(row, 'score')).toBe('6,412,830');
  });

  it('step the cards in from the live one', () => {
    const rows = [false, false, true, false].map((live) => ({ live }) as LeaderboardRow);
    expect(cardOffsets(rows, 18)).toEqual([36, 18, 0, 18]);
    expect(cardOffsets(rows.slice(0, 2), 18)).toEqual([0, 0]);
  });

  it('scale the aim and speed curves together and cut them where the play is', () => {
    const strains = { sectionMs: 400, startTime: 0, skills: { aim: [0, 4, 0], speed: [2, 2, 2] } };
    const { aim, speed } = skillCurves(strains, 300, 100);
    expect(aim.map((point) => point.x)).toEqual([50, 150, 250]);
    // Aim's middle (smoothed 2) is the highest: it reaches the top.
    expect(aim[1]!.y).toBeCloseTo(0, 9);
    expect(speed[1]!.y).toBeCloseTo(0, 9);
    expect(curveUpTo(aim, 100)).toEqual([50, 50, 100, 25]);
    expect(skillCurves({ ...strains, skills: {} }, 300, 100)).toEqual({ aim: [], speed: [] });
  });
});

describe("the overlays' theme", () => {
  const look = panelLook(BUILTIN_LAYOUT_PRESETS[1]!.theme as ComponentTheme);

  it('reads colour options as theme roles or fixed colours', () => {
    expect(optionColour('accent', look)).toBe(0x8e9aff);
    expect(optionColour('muted', look)).toBe(0x93939d);
    expect(optionColour('#232328', look)).toBe(0x232328);
    expect(mixColour(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(look.numbers[0]).toBe('Saira Semi Condensed');
    // Labels and text too: the flat theme is drawn in Saira Semi Condensed alone.
    expect(look.body[0]).toBe('Saira Semi Condensed');
    expect(look.uppercase).toBe(true);
    expect(look.letterSpacing).toBeGreaterThan(0);
  });

  it('gives a player always the same stand-in picture', () => {
    expect(placeholderTone('Player')).toBe(placeholderTone('Player'));
  });
});

const BASE: HudState = {
  score: 6_412_830,
  combo: 412,
  accuracy: 0.9842,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [true, false], counts: [3, 1] },
  hitError: { unstableRate: 84.2, marks: [{ offset: 10, result: 300, fade: 0.2 }], average: 0 },
  judgements: { count300: 10, count100: 2, count50: 0, countMiss: 1 },
};

const FRAME: WidgetFrame = {
  time: 2000,
  progress: { fraction: 0.5, elapsedMs: 1000, totalMs: 2000, intro: false },
  bpm: null,
  stars: null,
  pp: { current: 612.4, fc: 655, ss: 700 },
  health: 1,
  grade: 'S',
  strainPosition: 0.4,
  leaderboard: null,
};

/** The small text styles, which no built-in preset uses: on the default layout's elements. */
function smallTextElements(): PlacedElement[] {
  return defaultLayout()
    .elements.filter((element) => ['score', 'accuracy', 'combo'].includes(element.type))
    .map((element) => {
      const styleId = `builtin:${element.type}.small`;
      const options = defaultOptions(BUILTIN_STYLES.get(styleId)!.options);
      return { ...element, id: `${element.type}Small`, styleId, options, rect: null };
    });
}

/**
 * Every element of the built-in presets' layouts but the playfield, in their styles, and the
 * small text styles.
 */
function layoutPresetElements(): PlacedElement[] {
  return [
    ...BUILTIN_LAYOUT_PRESETS.flatMap(
      (preset) => applyBuiltinLayoutPreset(preset, BUILTIN_STYLES).layout.elements,
    ),
    ...smallTextElements(),
  ].filter((element) => element.type !== 'playfield');
}

/** The texts shown, leaving out hidden parts. */
function texts(node: Container): string[] {
  if (!node.visible) return [];
  if (node instanceof Text) return [node.text];
  return node.children.flatMap((child) => texts(child));
}

function made(element: PlacedElement, theme: ComponentTheme = CLASSIC_THEME) {
  const resolved = resolveHudStyle(element);
  if (!('style' in resolved) || resolved.style.placement !== 'box') throw new Error(element.id);
  expect(resolved.warning).toBeNull();
  const part = resolved.style.create(
    {
      skin: { textures: NO_TEXTURES, ini: defaultSkinIni() },
      hitWindows: WINDOWS,
      theme,
      colours: { accent: 0, judgement: { 300: 0, 100: 0, 50: 0, miss: 0 } },
      media: new AssetMedia(),
      background: () => null,
    },
    resolved.options,
    resolved.style.defaultBox,
  );
  part.layout(FULL_HD);
  return part;
}

describe('the overlay styles', () => {
  const overlays = layoutPresetElements().filter(
    (element) => !element.styleId.endsWith('.skin') && element.type !== 'countdown',
  );

  it('draw without widget values, a leaderboard, a layout preset or the key history', () => {
    expect(overlays.length).toBeGreaterThan(10);
    for (const element of overlays) {
      const part = made(element);
      expect(() => part.update(BASE, 2000)).not.toThrow();
      expect(() =>
        part.update({ ...BASE, widgets: FRAME, widgetSources: null }, 2000),
      ).not.toThrow();
      part.destroy();
    }
  });

  it('hide what needs the widget values until they are known, and show — for what is unknown', () => {
    const mapInfo = layoutPresetElements().find((element) => element.type === 'mapInfo')!;
    const bar = made(mapInfo);
    bar.update(BASE, 0);
    expect(texts(bar.display)).toEqual([]);
    bar.update({ ...BASE, widgets: FRAME, widgetSources: null }, 2000);
    const shown = texts(bar.display);
    // Stars, BPM, global and map rank unknown; the score, accuracy and grade known.
    expect(shown.filter((text) => text === '—')).toHaveLength(4);
    expect(shown).toContain('6,412,830');
    expect(shown).toContain('98.42%');
    expect(shown).toContain('S');
    const board = made(layoutPresetElements().find((element) => element.type === 'leaderboard')!);
    board.update({ ...BASE, widgets: FRAME }, 2000);
    expect(board.display.children[0]!.visible).toBe(false);
  });

  it('write the play as the presets show it', () => {
    const element = (styleId: string) =>
      layoutPresetElements().find((candidate) => candidate.styleId === styleId)!;
    const state = { ...BASE, widgets: FRAME };
    const shown = (styleId: string) => {
      const part = made(element(styleId));
      part.update(state, 2000);
      return texts(part.display);
    };
    expect(shown('builtin:score.small')).toContain('6,412,830');
    expect(shown('builtin:accuracy.small')).toEqual(['98.42%', 'Acc']);
    expect(shown('builtin:combo.small')).toEqual(['412x', 'Combo']);
    expect(shown('builtin:pp.plain')).toEqual(['PP', '612']);
    expect(shown('builtin:hitError.ur')).toEqual(['Miss', '1', 'UR', '84.20', '100', '2']);
    // Without the difficulty's max combo the combo box writes an `x`.
    expect(shown('builtin:combo.box')).toEqual(['Combo', '412', 'x']);
    expect(shown('builtin:pp.box')).toEqual(['PP', '612', ' / 655']);
  });

  it('draw the key trail from the history, the same at a time however it was reached', () => {
    const trail = made(
      layoutPresetElements().find((element) => element.styleId === 'builtin:keys.trail')!,
    );
    /** The first key's bars at `time`: their left and right edges in the lane. */
    const drawn = (time: number, clockRate: number): number[] => {
      trail.update({ ...BASE, keyHistory: { presses: [PRESSES, []], clockRate } }, time);
      // Each lane is its track, its bars, its label box idle and held.
      const bounds = (trail.display.children[0]!.children[1] as Graphics).bounds;
      return [bounds.minX, bounds.maxX].map((edge) => Math.round(edge * 100) / 100);
    };
    // The lane is 290 px (360 less the label box and its gap); at 600 px/s the press held
    // from 2000 is 300 ms = 180 px long at 2300.
    expect(drawn(2300, 1)).toEqual([110, 290]);
    drawn(4000, 1);
    drawn(1200, 1);
    expect(drawn(2300, 1)).toEqual([110, 290]);
    // DT (1.5 beatmap ms per real ms): the same 300 beatmap ms are 200 real ms, 120 px.
    expect(drawn(2300, 1.5)).toEqual([170, 290]);
    // HT: 400 real ms, 240 px.
    expect(drawn(2300, 0.75)).toEqual([50, 290]);
  });

  it('keep an element’s box between styles drawn at the same size, else take the new size', () => {
    expect(boxOnStyleChange('builtin:keys.classic', 'builtin:keys.trail')).toEqual({
      width: 360,
      height: 96,
    });
    // Two box styles of one type drawn at different sizes (190 x 40 and 220 x 64).
    expect(boxOnStyleChange('builtin:pp.classic', 'builtin:pp.box')).toEqual({
      width: 220,
      height: 64,
    });
    expect(boxOnStyleChange('builtin:pp.box', 'builtin:pp.box')).toBe('keep');
    expect(boxOnStyleChange('builtin:score.skin', 'builtin:score.small')).toBe('own');
    expect(boxOnStyleChange('builtin:score.skin', 'builtin:score.skin')).toBe('keep');
  });

  it('have boxes of their own that the built-in presets place them in at their size', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      for (const element of preset.layout.elements) {
        if (element.rect === null) continue;
        const resolved = resolveHudStyle(element as PlacedElement);
        if (!('style' in resolved) || resolved.style.placement !== 'box') continue;
        const { width, height } = resolved.style.defaultBox;
        // Documented deviation: Stable+ draws the classic hit error bar (400 x 44) flatter.
        if (preset.id === 'builtin:stable-plus' && element.id === 'hitError') continue;
        expect([element.rect.width, element.rect.height], `${preset.id} ${element.id}`).toEqual([
          width,
          height,
        ]);
      }
    }
  });

  it('are drawn by the HUD from a preset with no warning', () => {
    const preset = applyBuiltinLayoutPreset(BUILTIN_LAYOUT_PRESETS[1]!, BUILTIN_STYLES);
    const hud = new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, preset);
    expect(hud.warnings).toEqual([]);
    hud.layout(FULL_HD);
    hud.update({ ...BASE, widgets: FRAME, widgetSources: {} as WidgetSources }, 2000);
    hud.destroy();
  });
});
