/**
 * The flat overlay styles (the leaderboard rows and cards, the strain area, the map info bar): the
 * numbers they write, the theme's colours, and that every style
 * draws without the play's widget values, a leaderboard, a layout preset or the key history (offline,
 * no osu! API, no helper) without throwing.
 */
import { NO_KEYS } from '@ord/core';
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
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
  LeaderboardRow,
  PlacedElement,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import { Hud } from '../src/render/hud/hud.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { boxOnStyleChange, resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { mixColour, optionColour, panelLook, placeholderTone } from '../src/render/hud/panel.ts';
import { cardOffsets } from '../src/render/hud/widget-board-cards.ts';
import { boardValue } from '../src/render/hud/board-value.ts';
import { formatRank } from '../src/render/hud/widget-map-info.ts';
import { curveUpTo, skillCurves } from '../src/render/hud/widget-strain-area.ts';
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

describe('the overlay numbers', () => {
  it('write ranks and board values', () => {
    expect(formatRank(1284)).toBe('#1,284');
    expect(formatRank(null)).toBe('—');
    expect(formatRank(undefined)).toBe('—');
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
    expect(shown('builtin:accuracy.small')).toEqual(['Acc', '98.42%']);
    expect(shown('builtin:combo.small')).toEqual(['412x', 'Combo']);
    expect(shown('builtin:pp.plain')).toEqual(['612', 'PP']);
    expect(shown('builtin:hitError.ur')).toEqual(['Miss', '1', 'UR', '84.20', '100', '2']);
    // Without the difficulty's max combo the combo box writes an `x`.
    expect(shown('builtin:combo.box')).toEqual(['Combo', '412', 'x']);
    expect(shown('builtin:pp.box')).toEqual(['PP', '612', ' / 655']);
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
