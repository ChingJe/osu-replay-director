/**
 * The information widgets (pp, stars, BPM, strain graph, leaderboard, player info, health,
 * progress) and the skin's key overlay: what each shows for the play's widget values, that
 * nothing shows before those are known, the formats of their numbers, and the HUD placing and
 * showing every element as the layout asks.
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
  BUILTIN_ELEMENTS,
  CLASSIC_THEME,
  NO_KEYS,
  defaultLayout,
  defaultSkinIni,
  toFrameRect,
} from '@ord/core';
import type { LeaderboardRow, OptionValues, OsuUser, WidgetFrame, WidgetSources } from '@ord/core';
import { Hud } from '../src/render/hud/hud.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import {
  colourNumber,
  formatClock,
  formatPp,
  formatStars,
  groupDigits,
} from '../src/render/hud/info-format.ts';
import { SKIN_KEY_COLOURS, SkinKeyOverlay, skinKeyStates } from '../src/render/hud/skin-keys.ts';
import {
  LeaderboardWidget,
  ROW_SLIDE_MS,
  shortName,
  visibleRows,
} from '../src/render/hud/widget-leaderboard.ts';
import { widgetColours } from '../src/render/hud/widget.ts';
import { initialOf, shownMods } from '../src/render/hud/widget-player.ts';
import { areaUnder, strainCurve } from '../src/render/hud/widget-strain.ts';
import { computeLayout } from '../src/render/layout.ts';
import { starColor } from '../src/render/star-colors.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };

function row(rank: number, username: string, score: number, live = false): LeaderboardRow {
  return {
    rank,
    username,
    userId: live ? null : rank,
    pp: score,
    score,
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
  pp: { current: 123.4, fc: 140.2, ss: 300 },
  health: 0.5,
  grade: 'A',
  strainPosition: 0.5,
  leaderboard: {
    rows: [row(1, 'Alpha', 400), row(2, 'Bravo', 300), row(3, 'Player', 123, true)],
    liveRank: 3,
  },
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
  leaderboard: { scores: [], order: 'pp' },
  player: null,
  playerName: 'Player',
  avatars: [],
  markedFailTime: null,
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

/** The information widgets, as the default layout has them. */
const INFO_IDS = [
  'pp',
  'stars',
  'bpm',
  'strainGraph',
  'leaderboard',
  'playerInfo',
  'health',
  'progress',
] as const;

const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;

/** The widget of the default layout's element `id`, made by its style with `options`. */
function widget(id: (typeof INFO_IDS)[number], options: OptionValues = {}) {
  const element = defaultLayout().elements.find((entry) => entry.id === id)!;
  const resolved = resolveHudStyle({ ...element, options: { ...element.options, ...options } });
  if (!('style' in resolved) || resolved.style.placement !== 'box') throw new Error(id);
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

describe('the numbers of the information widgets', () => {
  it('groups thousands, rounds pp, rounds stars down and writes times as m:ss', () => {
    expect(groupDigits(0)).toBe('0');
    expect(groupDigits(1234567.6)).toBe('1,234,568');
    expect(groupDigits(-1500)).toBe('-1,500');
    expect(formatPp(123.5)).toBe('124');
    expect(formatPp(1499.4)).toBe('1,499');
    expect(formatPp(null)).toBe('—');
    expect(formatStars(5.999)).toBe('5.99');
    expect(formatStars(4.35)).toBe('4.35');
    expect(formatStars(-1)).toBe('0.00');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65_999)).toBe('1:05');
    expect(formatClock(3_600_000)).toBe('60:00');
    expect(colourNumber('#4fc0ff')).toBe(0x4fc0ff);
    expect(colourNumber('red')).toBe(0xffffff);
  });
});

describe('the information widgets', () => {
  it('show nothing before the play’s values are known', () => {
    for (const id of INFO_IDS) {
      const made = widget(id);
      made.update(state(null), 0);
      expect(texts(made.display), id).toEqual([]);
      expect(made.display.children[0]!.visible, id).toBe(false);
      made.update({ ...BASE }, 0);
      expect(made.display.children[0]!.visible, id).toBe(false);
    }
  });

  it('pp: the current pp with its unit, the FC pp below while it differs', () => {
    const pp = widget('pp');
    pp.update(state(FRAME), 0);
    expect(texts(pp.display)).toEqual(['123', 'PP', 'FC 140']);
    pp.update(state({ ...FRAME, pp: { current: 140.4, fc: 140.2, ss: 300 } }), 0);
    expect(texts(pp.display)).toEqual(['140', 'PP']);
    pp.update(state({ ...FRAME, pp: { current: null, fc: null, ss: null } }), 0);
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
    expect(textNodes(stars.display)[0]!.tint).toBe(colour);
    stars.update(state({ ...FRAME, stars: null }), 0);
    expect(stars.display.children[0]!.visible).toBe(false);
  });

  it('BPM: the tempo as heard, rounded, the unit after its digits', () => {
    const bpm = widget('bpm');
    bpm.update(state(FRAME), 0);
    expect(texts(bpm.display)).toEqual(['180', 'BPM']);
    const [value, unit] = textNodes(bpm.display);
    expect(unit!.x).toBeGreaterThan(value!.x + 3 * 26 * 0.6);
    bpm.update(state({ ...FRAME, bpm: null }), 0);
    expect(bpm.display.children[0]!.visible).toBe(false);
  });

  it('progress: the time played and the length', () => {
    const progress = widget('progress');
    progress.update(state(FRAME), 0);
    expect(texts(progress.display)).toEqual(['1:05', '4:01']);
  });

  it('health: a bar, shown while the values are known', () => {
    const health = widget('health');
    health.update(state(FRAME), 0);
    expect(health.display.children[0]!.visible).toBe(true);
  });

  it('strain graph: needs the peaks and a position', () => {
    const graph = widget('strainGraph');
    graph.update(state(FRAME), 0);
    expect(graph.display.children[0]!.visible).toBe(true);
    graph.update(state({ ...FRAME, strainPosition: null }), 0);
    expect(graph.display.children[0]!.visible).toBe(false);
    graph.update(state(FRAME, { ...SOURCES, difficulty: null }), 0);
    expect(graph.display.children[0]!.visible).toBe(false);
  });
});

describe('the strain curve', () => {
  const strains = {
    sectionMs: 400,
    startTime: 0,
    skills: {
      aim: [1, 2, 4, 2],
      speed: [1, 2, 0, 2],
      aimNoSliders: [9, 9, 9, 9],
      other: [50, 50, 50, 50],
    },
  };

  it('sums aim and speed, smooths over three sections and fills the height', () => {
    // Sums 2, 4, 4, 4; smoothed 2, 3.5, 4, 3.
    const curve = strainCurve(strains, 800, 60);
    expect(curve.map((point) => point.x)).toEqual([100, 300, 500, 700]);
    const y = (value: number) => 58 - (value / 4) * 52;
    [2, 3.5, 4, 3].forEach((value, index) => {
      expect(curve[index]!.y).toBeCloseTo(y(value), 9);
    });
  });

  it('is empty without sections and flat without strain', () => {
    expect(strainCurve({ sectionMs: 400, startTime: 0, skills: {} }, 800, 60)).toEqual([]);
    const flat = strainCurve({ sectionMs: 400, startTime: 0, skills: { aim: [0, 0] } }, 800, 60);
    expect(flat.map((point) => point.y)).toEqual([58, 58]);
  });

  it('outlines the area under the curve up to a point, cut where it ends', () => {
    const curve = [
      { x: 100, y: 40 },
      { x: 300, y: 20 },
    ];
    expect(areaUnder(curve, 200, 60)).toEqual([0, 60, 0, 40, 100, 40, 200, 30, 200, 60]);
    expect(areaUnder(curve, 800, 60)).toEqual([0, 60, 0, 40, 100, 40, 300, 20, 800, 20, 800, 60]);
    expect(areaUnder(curve, 0, 60)).toEqual([]);
    expect(areaUnder([], 400, 60)).toEqual([]);
  });
});

describe('the leaderboard', () => {
  const rows = [
    row(1, 'Alpha', 900),
    row(2, 'Bravo', 800),
    row(3, 'Charlie', 700),
    row(4, 'Delta', 600),
    row(5, 'Echo', 500),
    row(6, 'Player', 100, true),
  ];

  it('shows the first rows, or the first but one and the live row below them', () => {
    expect(visibleRows(rows, 5).map((r) => r.username)).toEqual([
      'Alpha',
      'Bravo',
      'Charlie',
      'Delta',
      'Player',
    ]);
    expect(visibleRows(rows, 6)).toHaveLength(6);
    expect(visibleRows(rows.slice(0, 2), 5)).toHaveLength(2);
  });

  it('cuts long names short', () => {
    expect(shortName('Short')).toBe('Short');
    expect(shortName('ThisNameIsTooLongToFit')).toBe('ThisNameIsToo…');
    expect([...shortName('ThisNameIsTooLongToFit')]).toHaveLength(14);
  });

  it('writes pp or the score by the order, and highlights the live row', () => {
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
    const bySource = { ...SOURCES, leaderboard: { scores: [], order: 'score' as const } };
    const scored = {
      ...FRAME,
      leaderboard: {
        rows: [row(1, 'Alpha', 1_234_567), row(2, 'Player', 5000, true)],
        liveRank: 2,
      },
    };
    board.update(state(scored, bySource), 0);
    expect(texts(board.display)).toEqual(['#1', 'Alpha', '1,234,567', '#2', 'Player', '5,000']);
    const root = board.display.children[0]!;
    const boxes = root.children as Container[];
    // Each row: its plain and its live background, then its texts.
    const backgrounds = (box: Container) => [box.children[0]!.visible, box.children[1]!.visible];
    expect(boxes.slice(0, 2).map(backgrounds)).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(boxes.slice(2).map((box) => box.visible)).toEqual([false, false, false]);
  });

  it('keeps between 3 and 10 rows', () => {
    const many = Array.from({ length: 12 }, (_, i) => row(i + 1, `P${i}`, 100 - i));
    const shown = (rowsOption: number) => {
      const rect = BUILTIN_ELEMENTS.find((element) => element.id === 'leaderboard')!.rect!;
      const board = new LeaderboardWidget(rect, widgetColours(CLASSIC_THEME), rowsOption);
      board.update(state({ ...FRAME, leaderboard: { rows: many, liveRank: 1 } }), 0);
      return texts(board.display).length / 3;
    };
    expect(shown(5)).toBe(5);
    expect(shown(1)).toBe(3);
    expect(shown(20)).toBe(10);
  });

  it('slides a row that moves up while playing on, and places it at once after a seek', () => {
    const board = widget('leaderboard');
    const before = { rows: [row(1, 'Alpha', 400), row(2, 'Player', 300, true)], liveRank: 2 };
    const after = {
      rows: [{ ...row(1, 'Player', 500, true) }, { ...row(2, 'Alpha', 400), userId: 1 }],
      liveRank: 1,
    };
    const boxes = () => (board.display.children[0]!.children as Container[]).slice(0, 2);
    board.update(state({ ...FRAME, leaderboard: before }), 1900);
    expect(boxes().map((box) => box.y)).toEqual([0, 44]);
    board.update(state({ ...FRAME, leaderboard: after }), 2000);
    // The live row is shown first now, still where it was; Alpha where it was.
    expect(boxes().map((box) => box.y)).toEqual([44, 0]);
    board.update(state({ ...FRAME, leaderboard: after }), 2000 + ROW_SLIDE_MS / 2);
    const [live, alpha] = boxes().map((box) => box.y);
    expect(live).toBeGreaterThan(0);
    expect(live).toBeLessThan(22);
    expect(alpha).toBeGreaterThan(22);
    board.update(state({ ...FRAME, leaderboard: after }), 2000 + ROW_SLIDE_MS);
    expect(boxes().map((box) => box.y)).toEqual([0, 44]);
    // Back in time: placed at once.
    board.update(state({ ...FRAME, leaderboard: before }), 1500);
    expect(boxes().map((box) => box.y)).toEqual([0, 44]);
    // A seek forward, further than a frame or two: placed at once too.
    board.update(state({ ...FRAME, leaderboard: after }), 1500 + 251);
    expect(boxes().map((box) => box.y)).toEqual([0, 44]);
    // A step of 250 ms still slides.
    board.update(state({ ...FRAME, leaderboard: before }), 1500 + 251 + 250);
    expect(boxes().map((box) => box.y)).toEqual([44, 0]);
  });
});

describe('the player info', () => {
  const PLAYER = {
    userId: 2,
    username: 'Example Name',
    countryCode: 'TW',
    globalRank: 1284,
  } as OsuUser;

  it('takes the initial and leaves Classic out of a stable play’s mods', () => {
    expect(initialOf(' example name')).toBe('E');
    expect(initialOf('')).toBe('?');
    expect(shownMods(['HD', 'CL'], true)).toEqual(['HD']);
    expect(shownMods(['HD', 'CL'], false)).toEqual(['HD', 'CL']);
  });

  it('shows the name and the mods without the API, country and rank with it', () => {
    const info = widget('playerInfo');
    info.update(state(FRAME), 0);
    expect(texts(info.display)).toEqual(['P', 'Player', 'HD', 'DT']);
    info.update(state(FRAME, { ...SOURCES, player: PLAYER }), 0);
    // In the tree, the rank comes before the mods; it is drawn after them.
    expect(texts(info.display)).toEqual(['E', 'Example Name', 'TW', '#1,284', 'HD', 'DT']);
    info.update(state(FRAME, null), 0);
    expect(info.display.children[0]!.visible).toBe(false);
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

describe('the HUD’s layout', () => {
  const textures = NO_TEXTURES;

  /** Whether each element shows, by its id (by hiding it and seeing which holder's part goes). */
  function shown(hud: Hud): Record<string, boolean> {
    const parts = () => hud.container.children.map((holder) => holder.children[0]!.visible);
    const result: Record<string, boolean> = {};
    for (const { id } of BUILTIN_ELEMENTS) {
      const before = parts();
      hud.setVisible(id, false);
      const index = parts().findIndex((visible, i) => before[i] !== visible);
      result[id] = index >= 0;
      // Whatever it was before, it goes back.
      if (index >= 0) hud.setVisible(id, true);
    }
    return result;
  }

  it('shows the layout editor’s defaults: pp, progress, player info and leaderboard', () => {
    const visible = shown(new Hud(textures, defaultSkinIni(), WINDOWS));
    expect(visible).toMatchObject({
      skinScore: true,
      skinKeys: false,
      keys: true,
      score: false,
      pp: true,
      stars: false,
      bpm: false,
      strainGraph: false,
      leaderboard: true,
      playerInfo: true,
      health: false,
      progress: true,
    });
  });

  it('shows, hides and moves elements as the layout asks', () => {
    const layout = defaultLayout();
    const set = (id: string, change: object) =>
      Object.assign(
        layout.elements.find((element) => element.id === id)!,
        change,
      );
    set('skinScore', { visible: false });
    set('skinKeys', { visible: true });
    set('pp', { visible: false });
    set('strainGraph', { visible: true, rect: { x: 100, y: 900, width: 800, height: 60 } });
    set('keys', { rect: { x: 50, y: 400, width: 72, height: 160 } });
    const hud = new Hud(textures, defaultSkinIni(), WINDOWS, { layout, theme: CLASSIC_THEME });
    hud.layout(FULL_HD);
    expect(shown(hud)).toMatchObject({
      skinScore: false,
      skinKeys: true,
      pp: false,
      strainGraph: true,
      keys: true,
    });
    // Where a shown element is: the holder of the part that its hiding hides.
    const position = (id: string) => {
      const holders = hud.container.children;
      const before = holders.map((holder) => holder.children[0]!.visible);
      hud.setVisible(id, false);
      const index = holders.findIndex((holder, i) => before[i] && !holder.children[0]!.visible);
      hud.setVisible(id, true);
      return [holders[index]!.x, holders[index]!.y];
    };
    expect(position('strainGraph')).toEqual([100, 900]);
    expect(position('keys')).toEqual([50, 400]);
  });

  it('keeps every information widget inside frames of other shapes', () => {
    for (const id of INFO_IDS) {
      const rect = BUILTIN_ELEMENTS.find((element) => element.id === id)!.rect!;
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
