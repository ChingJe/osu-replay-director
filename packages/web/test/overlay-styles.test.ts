/**
 * The flat overlay styles (the strain area and the styles that are style packs): the numbers they
 * write, the theme's colours, and that every style
 * draws without the play's widget values, a leaderboard, a layout preset or the key history (offline,
 * no osu! API, no helper) without throwing.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { NO_KEYS } from '@ord/core';
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  applyBuiltinLayoutPreset,
  defaultOptions,
  defaultSkinIni,
  savedElementClips,
} from '@ord/core';
import type { ComponentTheme, LayoutRect, WidgetFrame, WidgetSources } from '@ord/core';
import type { ElementLook } from '@ord/core/edit';
import { Hud } from '../src/render/hud/hud.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { boxOnStyleChange, resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import type { FillingElement } from '../src/render/hud/hud-styles.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { hudLookOf } from './hud-look.ts';
import { newTimeline } from './project-fixtures.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

// The shapes of the packs are drawn smooth on canvases that only write down what they are asked.
useRecordingCanvases();

fakeTextMeasuring();

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;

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
  pp: { current: 612.4, fc: 655, ss: 700, fcNow: 660 },
  health: 1,
  grade: 'S',
  strainPosition: 0.4,
  board: () => null,
};

const SOURCES: WidgetSources = {
  client: 'lazer',
  mods: [{ acronym: 'HD' }],
  clockRate: 1,
  firstObjectTime: 1000,
  lastObjectEnd: 3000,
  introStart: 0,
  bpm: [],
  difficulty: null,
  performance: null,
  boards: () => null,
  player: null,
  playerName: 'Player',
  avatars: [],
  markedFailTime: null,
  sliderBreakTimes: [],
};

/** A look of a saved clip: with the id of the clip, and its box (null: the style's own). */
interface Look extends ElementLook {
  id: string;
  rect: LayoutRect | null;
}

function looksOf(tracks: typeof DEFAULT_PRESET_TRACKS): Look[] {
  return savedElementClips(tracks).map((clip) => ({
    id: clip.id,
    type: clip.type,
    styleId: clip.styleId,
    options: clip.options,
    theme: clip.theme,
    rect: clip.transform.rect,
  }));
}

/** The small text styles, which no built-in preset uses: on the default look's clips. */
function smallTextElements(): Look[] {
  return looksOf(DEFAULT_PRESET_TRACKS)
    .filter((element) => ['score', 'accuracy', 'combo'].includes(element.type))
    .map((element) => {
      const styleId = `builtin:${element.type}.small`;
      const options = defaultOptions(BUILTIN_STYLES.get(styleId)!.options);
      return { ...element, id: `${element.type}Small`, styleId, options, rect: null };
    });
}

/**
 * Every element of the built-in presets' tracks but the playfield, in their styles, and the
 * small text styles.
 */
function layoutPresetElements(): Look[] {
  return [
    ...BUILTIN_LAYOUT_PRESETS.flatMap((preset) =>
      looksOf(applyBuiltinLayoutPreset(preset, BUILTIN_STYLES).tracks),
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

function made(element: Look, theme: ComponentTheme = CLASSIC_THEME) {
  const resolved = resolveHudStyle(element, 'horizontal');
  if (!('style' in resolved) || resolved.style.placement === 'anchored')
    throw new Error(element.id);
  expect(resolved.warning).toBeNull();
  const context = {
    skin: { textures: NO_TEXTURES, ini: defaultSkinIni() },
    hitWindows: WINDOWS,
    theme,
    colours: { accent: 0, judgement: { 300: 0, 100: 0, 50: 0, miss: 0 } },
    media: new AssetMedia(),
    background: () => null,
  };
  const { style } = resolved;
  // A style that fills its box is laid out in it, which is its default box here.
  const part =
    style.placement === 'fill'
      ? style.create(context, resolved.options)
      : style.create(context, resolved.options, style.defaultBox);
  if (style.placement === 'fill') {
    (part as FillingElement).resize(style.defaultBox.width, style.defaultBox.height);
  }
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
    expect(texts(board.display)).toEqual([]);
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
    expect(shown('builtin:pp.box')).toEqual(['PP', '612', ' / 660']);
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

  it('have boxes of their own that the built-in presets place them in at their proportions', () => {
    // The side blocks are drawn smaller, out at the frame's edges; the rest at their size.
    const sides = new Set(['strainGraph', 'leaderboard', 'keys']);
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      for (const element of looksOf(applyBuiltinLayoutPreset(preset, BUILTIN_STYLES).tracks)) {
        if (element.rect === null) continue;
        const resolved = resolveHudStyle(element, 'horizontal');
        if (!('style' in resolved) || resolved.style.placement !== 'box') continue;
        const { width, height } = resolved.style.defaultBox;
        // Documented deviation: Stable+ draws the classic hit error bar (400 x 44) flatter.
        if (preset.id === 'builtin:stable-plus' && element.type === 'hitError') continue;
        const label = `${preset.id} ${element.id}`;
        const scale = element.rect.width / width;
        // The Showcase leaderboard's box (315 by 408) is the natural 340 by 440 at 0.927 in whole
        // pixels: its sides are 0.1 % apart in scale. Every other box is exactly in proportion.
        const inWholePixels = preset.id === 'builtin:showcase' && element.type === 'leaderboard';
        if (inWholePixels) {
          expect(Math.abs(element.rect.height / height / scale - 1), label).toBeLessThan(0.002);
        } else if (preset.id === 'builtin:hairline-vertical' && element.type === 'health') {
          // As wide as the others and higher: its line, 1 px of the style, is thicker so.
          expect(element.rect.height / height, label).toBe(1.5);
        } else {
          expect(element.rect.height / height, label).toBeCloseTo(scale, 9);
        }
        // A vertical layout sizes what it takes from the horizontal styles.
        if (preset.shape === 'vertical') continue;
        if (sides.has(element.type)) expect(scale, label).toBeLessThanOrEqual(1);
        else expect(scale, label).toBe(1);
      }
    }
  });

  it('are drawn by the HUD from a preset with no warning', () => {
    const preset = applyBuiltinLayoutPreset(BUILTIN_LAYOUT_PRESETS[1]!, BUILTIN_STYLES);
    const look = hudLookOf(newTimeline(preset.tracks));
    const hud = new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, look);
    expect(hud.warnings).toEqual([]);
    hud.layout(FULL_HD);
    hud.update({ ...BASE, widgets: FRAME, widgetSources: SOURCES }, 2000);
    hud.destroy();
  });
});
