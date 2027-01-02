/**
 * The information widgets (pp, stars, BPM, strain graph, leaderboard, player info,
 * progress) and the skin's key overlay: what each shows for the play's widget values, that
 * nothing shows before those are known, and the formats of their numbers.
 */
import {
  Color,
  Container as PixiContainer,
  Text,
  Texture,
  updateRenderGroupTransforms,
} from 'pixi.js';
import type { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  NO_KEYS,
  defaultOptions,
  defaultSkinIni,
  starColor,
  toFrameRect,
} from '@ord/core';
import type { LeaderboardRow, OptionValues, OsuUser, WidgetFrame, WidgetSources } from '@ord/core';
import { widgetColours } from '../src/render/hud/widget.ts';
import { elementClipsOf } from '@ord/core/edit';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { SKIN_KEY_COLOURS, SkinKeyOverlay, skinKeyStates } from '../src/render/hud/skin-keys.ts';
import { computeLayout } from '../src/render/layout.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { newTimeline } from './project-fixtures.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

// The shapes of the packs are drawn smooth on canvases that only write down what they are asked.
useRecordingCanvases();

fakeTextMeasuring();

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };

function row(rank: number, username: string, score: number, live = false): LeaderboardRow {
  return {
    rank,
    username,
    userId: live ? null : rank,
    pp: score,
    score,
    total: score,
    accuracy: 0.98,
    maxCombo: 100,
    misses: 0,
    mods: [],
    grade: 'S',
    live,
  };
}

const FRAME: WidgetFrame = {
  time: 30_000,
  progress: { fraction: 0.25, elapsedMs: 65_400, totalMs: 241_000, intro: false },
  bpm: 179.6,
  stars: 5.437,
  pp: { current: 123.4, fc: 140.2, ss: 300, fcNow: 150 },
  health: 0.5,
  grade: 'A',
  strainPosition: 0.5,
  board: () => ({
    rows: [row(1, 'Alpha', 400), row(2, 'Bravo', 300), row(3, 'Player', 123, true)],
    liveRank: 3,
  }),
};

const SOURCES: WidgetSources = {
  client: 'stable',
  mods: [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }],
  clockRate: 1.5,
  firstObjectTime: 1000,
  lastObjectEnd: 241_000,
  introStart: 0,
  bpm: [],
  difficulty: {
    starRating: 6,
    maxCombo: 500,
    ssPp: 300,
    timedStars: [],
    strains: { sectionMs: 400, startTime: 0, skills: { aim: [1, 2, 4, 2], speed: [1, 2, 0, 2] } },
    calculatorVersion: '1',
  },
  performance: null,
  boards: () => ({ scores: [], order: 'pp' }),
  player: null,
  playerName: 'Player',
  avatars: [],
  markedFailTime: null,
  sliderBreakTimes: [],
};

const BASE: HudState = {
  score: 0,
  combo: 0,
  accuracy: 1,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
};

function state(widgets: WidgetFrame | null, sources: WidgetSources | null = SOURCES): HudState {
  return { ...BASE, widgets, widgetSources: sources };
}

/** The texts shown, top to bottom in the tree, leaving out hidden parts. */
function texts(node: Container): string[] {
  if (!node.visible) return [];
  if (node instanceof Text) return [node.text];
  return node.children.flatMap((child) => texts(child));
}

function textNodes(node: Container): Text[] {
  if (node instanceof Text) return [node];
  return node.children.flatMap((child) => textNodes(child));
}

/** The information widgets, as the default look has them. */
const INFO_IDS = [
  'pp',
  'stars',
  'bpm',
  'strainGraph',
  'leaderboard',
  'playerInfo',
  'progress',
] as const;

const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;

/** The widget of `type` in its classic style, made with `options` over the style's defaults. */
function widget(type: (typeof INFO_IDS)[number], options: OptionValues = {}) {
  const styleId = `builtin:${type}.classic`;
  const defaults = defaultOptions(BUILTIN_STYLES.get(styleId)!.options);
  const resolved = resolveHudStyle(
    { type, styleId, options: { ...defaults, ...options } },
    'horizontal',
  );
  if (!('style' in resolved) || resolved.style.placement !== 'box') throw new Error(type);
  const context = {
    skin: { textures: NO_TEXTURES, ini: defaultSkinIni() },
    hitWindows: WINDOWS,
    theme: CLASSIC_THEME,
    colours: widgetColours(CLASSIC_THEME),
    media: new AssetMedia(),
    background: () => null,
  };
  const made = resolved.style.create(context, resolved.options, resolved.style.defaultBox);
  made.layout(FULL_HD);
  return made;
}

describe('the information widgets', () => {
  it('show nothing before the play’s values are known', () => {
    for (const id of INFO_IDS) {
      const made = widget(id);
      made.update(state(null), 0);
      expect(texts(made.display), id).toEqual([]);
      made.update({ ...BASE }, 0);
      expect(texts(made.display), id).toEqual([]);
    }
  });

  it('pp: the current pp with its unit, the live FC pp below while it differs', () => {
    const pp = widget('pp');
    pp.update(state(FRAME), 0);
    expect(texts(pp.display)).toEqual(['123', 'PP', 'FC 150']);
    // The figure at the end of the play (`fc`) is not the one shown or compared.
    pp.update(state({ ...FRAME, pp: { current: 140.4, fc: 200, ss: 300, fcNow: 140.2 } }), 0);
    expect(texts(pp.display)).toEqual(['140', 'PP']);
    pp.update(state({ ...FRAME, pp: { current: null, fc: null, ss: null, fcNow: null } }), 0);
    expect(texts(pp.display)).toEqual(['—', 'PP']);
    const plain = widget('pp', { showFc: false });
    plain.update(state(FRAME), 0);
    expect(texts(plain.display)).toEqual(['123', 'PP']);
  });

  it('stars: the rating so far in its colour, nothing when unknown', () => {
    const stars = widget('stars');
    stars.update(state(FRAME), 0);
    expect(texts(stars.display)).toEqual(['5.43']);
    // The colour of the rating as shown.
    const colour = Number.parseInt(starColor(5.43).slice(1), 16);
    expect(colour).not.toBe(0xffffff);
    // White text multiplied by the colour.
    const value = textNodes(stars.display)[0]!;
    expect(new Color(value.style.fill as number).toNumber()).toBe(0xffffff);
    expect(value.tint).toBe(colour);
    stars.update(state({ ...FRAME, stars: null }), 0);
    expect(texts(stars.display)).toEqual([]);
  });

  it('BPM: the tempo as heard, rounded, the unit after its digits', () => {
    const bpm = widget('bpm');
    bpm.update(state(FRAME), 0);
    expect(texts(bpm.display)).toEqual(['180', 'BPM']);
    bpm.update(state({ ...FRAME, bpm: null }), 0);
    expect(texts(bpm.display)).toEqual([]);
  });
});

describe('the leaderboard', () => {
  it('writes pp or the score by the order', () => {
    const board = widget('leaderboard');
    board.update(state(FRAME), 0);
    expect(texts(board.display)).toEqual([
      '#1',
      'Alpha',
      '400pp',
      '#2',
      'Bravo',
      '300pp',
      '#3',
      'Player',
      '123pp',
    ]);
    const bySource = { ...SOURCES, boards: () => ({ scores: [], order: 'score' as const }) };
    const scored = {
      ...FRAME,
      board: () => ({
        rows: [row(1, 'Alpha', 1_234_567), row(2, 'Player', 5000, true)],
        liveRank: 2,
      }),
    };
    board.update(state(scored, bySource), 0);
    expect(texts(board.display)).toEqual(['#1', 'Alpha', '1,234,567', '#2', 'Player', '5,000']);
  });
});

describe('the player info', () => {
  const PLAYER = {
    userId: 2,
    username: 'Example Name',
    countryCode: 'TW',
    globalRank: 1284,
  } as OsuUser;

  it('shows the name and the mods without the API, country and rank with it', () => {
    const info = widget('playerInfo', { countryAs: 'code' });
    info.update(state(FRAME), 0);
    expect(texts(info.display)).toEqual(['P', 'Player', 'HD', 'DT']);
    info.update(state(FRAME, { ...SOURCES, player: PLAYER }), 0);
    // The name is the replay's, not the one the website has for the player now.
    expect(texts(info.display)).toEqual(['P', 'Player', 'TW', 'HD', 'DT', '#1,284']);
    info.update(state(FRAME, null), 0);
    expect(texts(info.display)).toEqual([]);
  });

  it('leaves Classic out of a stable play’s mods and keeps it in a lazer play’s', () => {
    const mods = [{ acronym: 'HD' }, { acronym: 'CL' }];
    const info = widget('playerInfo');
    info.update(state(FRAME, { ...SOURCES, client: 'stable', mods }), 0);
    expect(texts(info.display)).toEqual(['P', 'Player', 'HD']);
    info.update(state(FRAME, { ...SOURCES, client: 'lazer', mods }), 0);
    expect(texts(info.display)).toEqual(['P', 'Player', 'HD', 'CL']);
  });
});

/** Key images and `scoreentry` digits that are all one white square, enough to count sprites. */
const FAKE_KEY_TEXTURES = {
  image: () => Texture.WHITE,
  font: () => new Map([...'0123456789'].map((digit) => [digit, Texture.WHITE])),
} as unknown as SkinTextures;

describe("the skin's key overlay", () => {
  it('gives the play’s two keys to K1 and K2 or to M1 and M2 by their labels', () => {
    const keyboard = {
      ...NO_KEYS,
      labels: ['K1', 'K2'],
      down: [true, false],
      counts: [3, 0],
      pressed: [true, false],
    } as const;
    expect(skinKeyStates(keyboard)).toEqual([
      { held: true, text: '3' },
      { held: false, text: 'K2' },
      { held: false, text: 'M1' },
      { held: false, text: 'M2' },
    ]);
    const mouse = {
      ...NO_KEYS,
      labels: ['M1', 'M2'],
      down: [false, true],
      counts: [1, 2],
      pressed: [true, true],
    } as const;
    expect(skinKeyStates(mouse)).toEqual([
      { held: false, text: 'K1' },
      { held: false, text: 'K2' },
      { held: false, text: '1' },
      { held: true, text: '2' },
    ]);
  });

  it('shows a pressed key’s count, 0 when none of its presses counted, and the other pair', () => {
    const state = {
      ...NO_KEYS,
      labels: ['K1', 'K2'],
      counts: [5, 0],
      pressed: [true, true],
      other: { down: [true, false], counts: [0, 0], pressed: [true, false] },
    } as const;
    expect(skinKeyStates(state)).toEqual([
      { held: false, text: '5' },
      { held: false, text: '0' },
      { held: true, text: '0' },
      { held: false, text: 'M2' },
    ]);
  });

  it('draws nothing without the skin’s key image', () => {
    const textures = { image: () => null, font: () => new Map() } as unknown as SkinTextures;
    const keys = new SkinKeyOverlay({ textures, ini: defaultSkinIni() });
    keys.layout(FULL_HD);
    keys.update(BASE);
    expect(keys.display.children[0]!.visible).toBe(false);
  });

  it('tints and shrinks a held key', () => {
    const keys = new SkinKeyOverlay({ textures: FAKE_KEY_TEXTURES, ini: defaultSkinIni() });
    keys.layout(FULL_HD);
    keys.update({
      ...BASE,
      keys: {
        ...NO_KEYS,
        labels: ['M1', 'M2'],
        down: [true, false],
        counts: [1, 0],
        pressed: [true, true],
      },
    });
    const root = keys.display.children[0]!;
    // The background, then the four keys.
    const boxes = root.children.slice(1) as Container[];
    expect(boxes.map((box) => box.scale.x)).toEqual([1, 1, 0.75, 1]);
    expect((boxes[2]!.children[0] as Sprite).tint).toBe(SKIN_KEY_COLOURS.mouse);
    expect((boxes[0]!.children[0] as Sprite).tint).toBe(0xffffff);
    // Down the right edge, top to bottom.
    const right = FULL_HD.frame.width / FULL_HD.frame.skinScale;
    expect(boxes.every((box) => box.x < right && box.x > right - 40)).toBe(true);
    expect(boxes.map((box) => box.y)).toEqual([...boxes.map((box) => box.y)].sort((a, b) => a - b));
  });
});

describe("the skin's key overlay counts", () => {
  /** The name and the count of one key box, the count's digits as sprites. */
  function parts(box: Container) {
    const [, name, count] = box.children as [Sprite, Text, Container];
    return { name, count, digits: count.children.filter((child) => child.visible).length };
  }

  it('writes a count in the skin’s digits and its name until the key was pressed', () => {
    const keys = new SkinKeyOverlay({ textures: FAKE_KEY_TEXTURES, ini: defaultSkinIni() });
    keys.layout(FULL_HD);
    keys.update({
      ...BASE,
      keys: {
        ...NO_KEYS,
        labels: ['K1', 'K2'],
        down: [false, false],
        counts: [12, 0],
        pressed: [true, false],
      },
    });
    const boxes = keys.display.children[0]!.children.slice(1) as Container[];
    const first = parts(boxes[0]!);
    expect(first.name.visible).toBe(false);
    expect(first.count.visible).toBe(true);
    expect(first.digits).toBe(2);
    const second = parts(boxes[1]!);
    expect(second.name.visible).toBe(true);
    expect(second.name.text).toBe('K2');
    expect(second.count.visible).toBe(false);
  });

  it('tints the texts with the skin’s InputOverlayText colour', () => {
    const ini = defaultSkinIni();
    ini.colours.inputOverlayText = { r: 255, g: 128, b: 0 };
    const keys = new SkinKeyOverlay({ textures: FAKE_KEY_TEXTURES, ini });
    keys.layout(FULL_HD);
    keys.update({
      ...BASE,
      keys: {
        ...NO_KEYS,
        labels: ['K1', 'K2'],
        down: [false, false],
        counts: [3, 0],
        pressed: [true, true],
      },
    });
    const boxes = keys.display.children[0]!.children.slice(1) as Container[];
    expect(parts(boxes[1]!).name.style.fill).toBe(0xff8000);
    // What the renderer draws each digit with (as a BGR number): the tint of its container
    // multiplied down to it.
    const root = new PixiContainer({ isRenderGroup: true });
    root.addChild(keys.display);
    updateRenderGroupTransforms(root.renderGroup!, true);
    const digits = parts(boxes[0]!).count.children.filter((child) => child.visible);
    expect(digits.length).toBe(1);
    for (const digit of digits) expect(digit.groupColor).toBe(new Color(0xff8000).toBgrNumber());
    // The key's image is not tinted by it.
    const sprite = boxes[0]!.children[0] as Sprite;
    expect(sprite.groupColor).toBe(new Color(0xffffff).toBgrNumber());
  });
});

describe('the information widgets of the default look', () => {
  it('keep every widget inside frames of other shapes', () => {
    const clips = elementClipsOf(newTimeline());
    for (const type of INFO_IDS) {
      const rect = clips.find((clip) => clip.type === type)?.transform.rect;
      // The skin's elements place themselves; the widgets have a box.
      if (rect === undefined || rect === null) continue;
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
