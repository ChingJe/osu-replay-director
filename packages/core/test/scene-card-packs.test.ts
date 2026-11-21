/**
 * The built-in cards written as style packs: what their manifests declare, where their elements
 * are in the frame they draw (with all the data, without the osu! API, with a switch off), how
 * they enter, and the mapping rules of the generator that writes them (`cardPack`).
 */
import { describe, expect, it } from 'vitest';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardPack } from '../src/style-pack/builtin/scenes/card-pack.ts';
import type { CardPackSpec } from '../src/style-pack/builtin/scenes/card-pack.ts';
import { element, motion, rect } from '../src/style-pack/builtin/scenes/card-spec.ts';
import type { CardElement } from '../src/style-pack/builtin/scenes/card-spec.ts';
import {
  PLAYER_CARD_CLASSIC,
  classicElements,
} from '../src/style-pack/builtin/scenes/player-card-classic.ts';
import {
  PLAYER_CARD_COMPACT,
  compactElements,
} from '../src/style-pack/builtin/scenes/player-card-compact.ts';
import { PLACEHOLDER_TONES } from '../src/style-pack/builtin/shared.ts';
import { hashOf } from '../src/style-pack/run/text-functions.ts';
import { sceneValues } from '../src/style-pack/run/scene-values.ts';
import { themeColour, themeValues } from '../src/style-pack/run/theme-values.ts';
import type { FrameNode } from '../src/style-pack/run/frame-types.ts';
import type { Value } from '../src/style-pack/run/values.ts';
import type { StylePackManifest } from '../src/style-pack/types.ts';
import { validateStylePack } from '../src/style-pack/validate.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const ONLINE = SAMPLE_SCENE_DATA;
/** The sample play without the osu! API. */
const OFFLINE: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  beatmap: { ...SAMPLE_SCENE_DATA.beatmap, online: null },
  online: null,
};

/** The frame of a card pack at `time` ms of its own time, for a play and a theme. */
function cardFrame(
  manifest: StylePackManifest,
  data: SceneData,
  options: Record<string, boolean | string>,
  time: number,
  theme: Readonly<ComponentTheme> = CLASSIC_THEME,
): FrameNode[] {
  const values = sceneValues(data);
  values.set('scene.time', time);
  values.set('scene.length', manifest.scene!.natural);
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    const given = options[param.key] ?? param.default;
    params[param.key] = param.kind === 'colour' ? themeColour(theme.accent) : (given as Value);
  }
  return frameOf(manifest, {
    values: Object.fromEntries(values),
    params,
    theme: Object.fromEntries(themeValues(theme)),
    time,
    box: { width: 1920, height: 1080 },
  });
}

/** A node and where its parents put it: the box in the frame's pixels. */
interface Placed {
  readonly node: FrameNode;
  readonly x: number;
  readonly y: number;
}

/** Every node of a frame with its place in the frame, in drawing order. */
function placed(nodes: readonly FrameNode[], dx = 0, dy = 0): Placed[] {
  return nodes.flatMap((node): Placed[] => {
    const here = { node, x: dx + node.x, y: dy + node.y };
    return [here, ...(node.type === 'group' ? placed(node.children, here.x, here.y) : [])];
  });
}

const byId = (nodes: readonly FrameNode[], id: string): Placed | undefined =>
  placed(nodes).find((entry) => entry.node.id === id);

const box = (entry: Placed | undefined) =>
  entry === undefined
    ? null
    : { x: entry.x, y: entry.y, width: entry.node.width, height: entry.node.height };

describe('the manifests of the built-in player cards', () => {
  it('are sound, of the player card, and say how long they are made for and when they settle', () => {
    for (const manifest of [PLAYER_CARD_CLASSIC, PLAYER_CARD_COMPACT]) {
      const result = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json'], {
        allowBuiltin: true,
      });
      expect(result.ok, manifest.id).toBe(true);
      expect(manifest.type).toBe('playerCard');
      expect(manifest.box).toEqual({ width: 1920, height: 1080, resize: 'scale' });
      expect(manifest.place).toEqual({ x: 0, y: 0 });
      expect(manifest.author).toBe('osu-replay-director');
    }
    // The last element's delay and duration: the global rank and the total pp count up for 800 ms.
    expect(PLAYER_CARD_CLASSIC.scene).toEqual({
      natural: 4200,
      settle: 1230,
      background: { blur: 28, dim: 0.7, colour: '#0c1220' },
    });
    expect(PLAYER_CARD_COMPACT.scene).toEqual({
      natural: 3800,
      settle: 1120,
      background: { blur: 32, dim: 0.82, colour: '#0c0c0e' },
    });
  });

  it('have the options of the cards they replace, and an accent that follows the theme', () => {
    const summary = (manifest: StylePackManifest) =>
      (manifest.params ?? []).map((param) => `${param.key}:${param.kind}=${String(param.default)}`);
    expect(summary(PLAYER_CARD_CLASSIC)).toEqual(['align:enum=center', 'accent:colour=accent']);
    expect(summary(PLAYER_CARD_COMPACT)).toEqual([
      'stats:boolean=true',
      'playCount:boolean=false',
      'accent:colour=accent',
    ]);
    const align = PLAYER_CARD_CLASSIC.params![0]!;
    expect(align.kind === 'enum' && align.choices).toEqual([
      { value: 'center', label: 'Centred' },
      { value: 'left', label: 'Left' },
    ]);
  });

  it('use no animations: the entrances are functions of the card’s time alone', () => {
    for (const manifest of [PLAYER_CARD_CLASSIC, PLAYER_CARD_COMPACT]) {
      expect(JSON.stringify(manifest.root)).not.toContain('"animations"');
      expect(manifest.keyframes).toBeUndefined();
    }
  });
});

describe('the classic player card’s frame', () => {
  const SETTLED = 4000;

  it('has every element where its description puts it, in either alignment', () => {
    for (const align of ['center', 'left'] as const) {
      const frame = cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align }, SETTLED);
      const card = classicElements(align).find((e) => e.id === 'card')!;
      // With all the data the panel is as large as the description says.
      const key = align === 'left' ? 'l' : 'c';
      expect(box(byId(frame, `${key}cardgroup`))).toEqual(card.rect);
      // Only the elements of the chosen alignment are drawn.
      expect(byId(frame, `${align === 'left' ? 'c' : 'l'}cardgroup`)).toBeUndefined();
      for (const e of classicElements(align)) {
        if (e.type === 'panel') continue;
        const found = box(byId(frame, `${key}${e.id.replaceAll('-', '')}group`));
        // The line of when the replay was recorded stands in for the API's data.
        expect(found, `${align} ${e.id}`).toEqual(e.requires.includes('offline') ? null : e.rect);
      }
    }
  });

  it('closes up without the osu! API: the panel keeps its margins round what is left and is centred again', () => {
    const frame = cardFrame(PLAYER_CARD_CLASSIC, OFFLINE, { align: 'center' }, SETTLED);
    const elements = classicElements('center');
    const idOf = (id: string): string => `c${id.replaceAll('-', '')}group`;
    // Only the avatar, the name and the line of when the replay was recorded are drawn.
    expect(byId(frame, idOf('avatar'))).toBeDefined();
    expect(byId(frame, idOf('played'))).toBeDefined();
    for (const gone of ['country', 'level', 'badges', 'global-rank', 'statistics', 'play-count']) {
      expect(byId(frame, idOf(gone)), gone).toBeUndefined();
    }
    const content = ['avatar', 'name', 'played'].map(
      (id) => elements.find((e) => e.id === id)!.rect,
    );
    const left = Math.min(...content.map((r) => r.x)) - 60;
    const right = Math.max(...content.map((r) => r.x + r.width)) + 60;
    const top = Math.min(...content.map((r) => r.y)) - 50;
    const bottom = Math.max(...content.map((r) => r.y + r.height)) + 50;
    const panel = box(byId(frame, idOf('card')))!;
    expect(panel.width).toBe(right - left);
    expect(panel.height).toBe(bottom - top);
    // Centred in the frame, horizontally and vertically.
    expect(panel.x + panel.width / 2).toBeCloseTo(960, 9);
    expect(panel.y + panel.height / 2).toBeCloseTo(540, 9);
    // The elements moved with it.
    const avatar = elements.find((e) => e.id === 'avatar')!.rect;
    expect(box(byId(frame, idOf('avatar')))!.x - panel.x).toBeCloseTo(avatar.x - left, 9);
  });
});

describe('the compact player card’s frame', () => {
  const elements = compactElements();
  const idOf = (id: string): string => `c${id.replaceAll('-', '')}group`;

  it('shrinks to what its switches leave and is centred vertically again', () => {
    const full = cardFrame(PLAYER_CARD_COMPACT, ONLINE, { stats: true, playCount: true }, 3500);
    expect(box(byId(full, idOf('card')))).toEqual({ x: 360, y: 290, width: 1200, height: 500 });
    const noGraph = cardFrame(PLAYER_CARD_COMPACT, ONLINE, { stats: true, playCount: false }, 3500);
    expect(byId(noGraph, idOf('play-count'))).toBeUndefined();
    const panel = box(byId(noGraph, idOf('card')))!;
    // The graph ends 50 below the stats' tile row; its bottom margin is kept.
    const stats = elements.find((e) => e.id === 'statistics')!.rect;
    expect(panel.height).toBe(stats.y + stats.height + 50 - (340 - 50));
    expect(panel.y + panel.height / 2).toBeCloseTo(540, 9);
    const neither = cardFrame(
      PLAYER_CARD_COMPACT,
      ONLINE,
      { stats: false, playCount: false },
      3500,
    );
    expect(byId(neither, idOf('statistics'))).toBeUndefined();
    expect(box(byId(neither, idOf('card')))!.height).toBeLessThan(panel.height);
  });

  it('draws the plays per month only with the API', () => {
    const offline = cardFrame(PLAYER_CARD_COMPACT, OFFLINE, { stats: true, playCount: true }, 3500);
    expect(byId(offline, idOf('play-count'))).toBeUndefined();
    expect(byId(offline, idOf('played'))).toBeDefined();
  });
});

describe('the avatar of a player without a picture', () => {
  it('is a disc in the tone the HUD gives the name, with the name’s first letter', () => {
    for (const name of ['Sample Player', 'x', 'Ünï']) {
      const data = { ...OFFLINE, player: { ...OFFLINE.player, name } };
      const frame = cardFrame(PLAYER_CARD_CLASSIC, data, { align: 'center' }, 4000);
      const disc = byId(frame, 'cavatarstandin')!.node;
      const tone = PLACEHOLDER_TONES[hashOf(name) % PLACEHOLDER_TONES.length]!;
      expect(disc.type === 'ellipse' && disc.fill).toMatchObject({
        kind: 'colour',
        r: Number.parseInt(tone.slice(1, 3), 16),
        g: Number.parseInt(tone.slice(3, 5), 16),
        b: Number.parseInt(tone.slice(5, 7), 16),
      });
      const letter = byId(frame, 'cavatarinitial')!.node;
      expect(letter.type === 'text' && letter.text).toBe(Array.from(name)[0]!.toUpperCase());
    }
  });

  it('shows a question mark for a name with no letter to show', () => {
    const data = { ...OFFLINE, player: { ...OFFLINE.player, name: '' } };
    const frame = cardFrame(PLAYER_CARD_CLASSIC, data, { align: 'center' }, 4000);
    const letter = byId(frame, 'cavatarinitial')!.node;
    expect(letter.type === 'text' && letter.text).toBe('?');
  });

  it('is not drawn when there is a picture', () => {
    const frame = cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 4000);
    expect(byId(frame, 'cavatarstandin')).toBeUndefined();
    expect(byId(frame, 'cavatarpicture')).toBeDefined();
  });
});

/** The sample play with the plays per month of the player: `counts`, from January 2020 on. */
function withMonths(counts: number[]): SceneData {
  const online = {
    ...ONLINE.player.online!,
    monthlyPlayCounts: counts.map((count, at) => ({
      month: `${2020 + Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`,
      count,
    })),
  };
  return { ...ONLINE, player: { ...ONLINE.player, online } };
}

describe('the plays per month of the classic card', () => {
  const at = (id: string) => `cplaycount${id}`;

  it('are drawn from two months on, and left out for fewer', () => {
    const drawn = (counts: number[]) =>
      byId(
        cardFrame(PLAYER_CARD_CLASSIC, withMonths(counts), { align: 'center' }, 4000),
        'cplaycountgroup',
      );
    expect(drawn([5])).toBeUndefined();
    expect(drawn([5, 6])).toBeDefined();
  });

  it('strokes only the line of the months, while the area is filled along the baseline', () => {
    const frame = cardFrame(
      PLAYER_CARD_CLASSIC,
      withMonths([1, 5, 3, 8, 2]),
      { align: 'center' },
      4000,
    );
    const area = byId(frame, at('area'))!.node;
    expect(area.type === 'polygon' && area.linePoints?.length).toBe(10);
    expect(area.type === 'polygon' && area.points.length).toBe(14);
  });

  it('puts the label of the highest month to its left only when it is far enough from the left edge', () => {
    // 100 months with the peak at a share of the chart: the label stands left of it from 180 px in.
    const peakAt = (share: number): SceneData => {
      const counts = Array.from({ length: 101 }, () => 10);
      counts[Math.round(share * 100)] = 500;
      return withMonths(counts);
    };
    const sideOf = (share: number): string | null => {
      const frame = cardFrame(PLAYER_CARD_CLASSIC, peakAt(share), { align: 'center' }, 4000);
      return byId(frame, at('labelboxleft'))
        ? 'left'
        : byId(frame, at('labelboxright'))
          ? 'right'
          : null;
    };
    // The chart is 804 px of months wide: 15 % is 120 px in (right), 25 % is 201 px in (left).
    expect(sideOf(0)).toBe('right');
    expect(sideOf(0.15)).toBe('right');
    expect(sideOf(0.25)).toBe('left');
    expect(sideOf(1)).toBe('left');
  });
});

describe('the text and the country of the classic card', () => {
  it('shrinks a name that is too wide for its column, in both directions', () => {
    const data = {
      ...ONLINE,
      player: { ...ONLINE.player, name: 'A name that is much too wide for its column' },
    };
    const frame = cardFrame(PLAYER_CARD_CLASSIC, data, { align: 'center' }, 4000);
    const name = byId(frame, 'cnametext')!.node;
    expect(name.type === 'text' && name.shrink).toBeLessThan(1);
    expect(name.type === 'text' && name.shrinkBoth).toBe(true);
    // A short one keeps its size.
    const shortName = { ...ONLINE, player: { ...ONLINE.player, name: 'Al' } };
    const short = byId(
      cardFrame(PLAYER_CARD_CLASSIC, shortName, { align: 'center' }, 4000),
      'cnametext',
    )!.node;
    expect(short.type === 'text' && short.shrink).toBe(1);
  });

  it('keeps room round the glyphs of a text with a shadow, and none round the code of the country', () => {
    const frame = cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 4000);
    const name = byId(frame, 'cnametext')!.node;
    expect(name.type === 'text' && name.bleed).toBe(12);
    const code = byId(frame, 'ccountrycode')!.node;
    expect(code.type === 'text' && code.bleed).toBeUndefined();
    expect(code.type === 'text' && code.shadow).toBeNull();
  });

  it('rounds the pill of the country by a sixth of its height, a little less', () => {
    const frame = cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 4000);
    const pill = byId(frame, 'ccountrypill')!.node;
    expect(pill.type === 'rect' && pill.radius).toEqual([6.4, 6.4, 6.4, 6.4]);
  });
});

describe('how the cards enter', () => {
  const elements = classicElements('center');
  const name = (frame: FrameNode[]) =>
    byId(frame, 'cnamegroup')!.node;

  it('are invisible before an element’s delay, move and fade in over its duration, and rest after', () => {
    // The name rises from 34 px below over 480 ms after 250 ms.
    const before = name(cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 249));
    expect(before.opacity).toBe(0);
    const start = name(cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 250));
    expect(start.opacity).toBe(0);
    expect(start.translate).toEqual([0, 34]);
    const half = name(cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 250 + 240));
    // Cubic ease-out: 1 - 0.5³ of the way.
    expect(half.opacity).toBeCloseTo(0.875, 12);
    expect(half.translate![1]).toBeCloseTo(34 * 0.125, 12);
    const done = name(cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 250 + 480));
    expect(done.opacity).toBe(1);
    expect(done.translate).toBeUndefined();
    const later = name(cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, 4100));
    expect(later.opacity).toBe(1);
  });

  it('count the global rank up to its text', () => {
    const rank = (time: number): string => {
      const frame = cardFrame(PLAYER_CARD_CLASSIC, ONLINE, { align: 'center' }, time);
      const nodes = placed(frame).filter(({ node }) => node.type === 'text');
      return (
        nodes.find(({ node }) => node.id === 'cglobalranktext')!.node as Extract<FrameNode, { type: 'text' }>
      ).text;
    };
    expect(rank(350)).toBe('#0');
    expect(rank(4000)).toBe('#1,284');
    const middle = rank(350 + 400);
    expect(Number(middle.replace(/[#,]/g, ''))).toBeGreaterThan(0);
    expect(Number(middle.replace(/[#,]/g, ''))).toBeLessThan(1284);
  });
});

// ---------------------------------------------------------------------------------------------
// The generator's mapping rules, on a card of its own
// ---------------------------------------------------------------------------------------------

const TINY: Pick<
  CardPackSpec,
  'styleId' | 'type' | 'name' | 'description' | 'natural' | 'background'
> = {
  styleId: 'playerCard.tiny',
  type: 'playerCard',
  name: 'Tiny',
  description: 'A card for the tests.',
  natural: 3000,
  background: { blur: 10, dim: 0.5, colour: '#000000' },
};

/** The pack of one layout of `elements` with a boolean parameter `extra` for the switches. */
function tiny(elements: CardElement[], when?: string): StylePackManifest {
  return cardPack({
    ...TINY,
    params: [{ key: 'extra', kind: 'boolean', label: 'Extra', default: true }],
    layouts: [{ key: 'k', ...(when === undefined ? {} : { when }), elements }],
  });
}

const nodesOf = (manifest: StylePackManifest): Record<string, unknown>[] => {
  const all: Record<string, unknown>[] = [];
  const walk = (list: unknown[]): void => {
    for (const node of list as Record<string, unknown>[]) {
      all.push(node);
      if (Array.isArray(node.children)) walk(node.children);
      if (node.item !== undefined) walk([node.item]);
    }
  };
  walk(manifest.root);
  return all;
};

const get = (manifest: StylePackManifest, id: string): Record<string, unknown> =>
  nodesOf(manifest).find((node) => node.id === id)!;

/** The test of when a node is shown, with the variables a long test is shared in written out. */
const shown = (manifest: StylePackManifest, id: string): unknown => {
  const { visible } = get(manifest, id);
  if (typeof visible !== 'string') return visible;
  return visible.replace(/var\(--(t\d+)\)/g, (_, name: string) => manifest.vars![name]!);
};

describe('the generator', () => {
  const PANEL = element('card', 'panel', rect(210, 200, 1500, 680), { enter: motion('scale', 0) });
  const TITLE = element('title', 'text', rect(300, 250, 600, 60), {
    text: 'A heading',
    style: { size: 40, weight: 700, colour: 'text', font: 'display' },
    enter: motion('rise', 100),
  });
  const NAME = element('name', 'text', rect(300, 330, 600, 60), {
    text: '{player.name}',
    style: { size: 40, weight: 700, colour: 'text', font: 'display' },
    enter: motion('rise', 200),
  });
  const RANK = element('rank', 'text', rect(1000, 330, 600, 60), {
    text: '{player.globalRank}',
    style: { size: 40, weight: 700, colour: 'text', font: 'display' },
    enter: motion('rise', 300, { countUp: true, duration: 800 }),
    requires: ['online'],
  });
  const SIDE = element('side', 'text', rect(1000, 420, 400, 40), {
    text: 'Switch {player.level}',
    enter: motion('slide', 400),
    requires: ['online'],
    option: 'extra',
  });

  it('writes each element as a group at its rectangle, shown while its data is there', () => {
    const pack = tiny([PANEL, TITLE, NAME, RANK, SIDE]);
    const rank = get(pack, 'krankgroup');
    expect(rank).toMatchObject({ type: 'group', x: 1000, y: 330, width: 600, height: 60 });
    // Its requirement and the field of its text, both.
    expect(shown(pack, 'krankgroup')).toBe('scene.online and player.globalRank.text != null');
    expect(shown(pack, 'knamegroup')).toBe('player.name.text != null');
    // A heading has no data to wait for.
    expect(shown(pack, 'ktitlegroup')).toBeUndefined();
    // A switch of the style: its parameter is part of the test.
    expect(shown(pack, 'ksidegroup')).toBe(
      'var(--extra) and scene.online and player.level.text != null',
    );
  });

  it('writes a panel as a group that hugs what is drawn of it, with the margins the description has', () => {
    const pack = tiny([PANEL, TITLE, NAME, RANK]);
    const panel = get(pack, 'kcardgroup');
    // The content spans x 300–1600, y 250–390: the margins are what is left of the panel's rectangle.
    expect(panel).toMatchObject({
      hug: true,
      padding: [250 - 200, 1710 - 1600, 880 - 390, 300 - 210],
    });
    // The plate is the first thing in it, as large as the group, and enters by the panel's motion.
    const plate = (panel.children as Record<string, unknown>[])[0]!;
    expect(plate).toMatchObject({ width: '100%', height: '100%', id: 'kcard-fill' });
    expect(plate.opacity).toBe('var(--m0d480)');
    expect(plate.scale).toBe('0.94 + 0.06 * var(--m0d480)');
  });

  it('shows a panel only while some of its content is drawn, the heading and the avatar not counting', () => {
    const pack = tiny([PANEL, TITLE, NAME, RANK]);
    // Substance: the name and the rank (the heading has no field).
    expect(shown(pack, 'kcardgroup')).toBe(
      '(player.name.text != null or scene.online and player.globalRank.text != null)',
    );
    // A panel of only a heading counts the heading.
    const heading = tiny([PANEL, TITLE]);
    expect(shown(heading, 'kcardgroup')).toBeUndefined();
    // An avatar does not count either.
    const picture = element('picture', 'avatar', rect(300, 250, 200, 200), {
      enter: motion('scale', 0),
    });
    expect(shown(tiny([PANEL, picture, RANK]), 'kcardgroup')).toBe(
      '(scene.online and player.globalRank.text != null)',
    );
  });

  it('puts a row that is centred in the description in a group that centres what is drawn of it', () => {
    const pack = tiny([PANEL, TITLE, NAME]);
    // The panel (210–1710) is centred on 960; the whole card (200–880) on 540.
    expect(get(pack, 'krow0')).toMatchObject({
      centerX: true,
      width: 1920,
      height: 1080,
      x: 0,
      y: 0,
    });
    expect(get(pack, 'kroot')).toMatchObject({ centerY: true });
    // An element at the left, outside any panel, is a row of its own that stays where it is.
    const loose = element('loose', 'text', rect(100, 960, 400, 40), {
      text: 'Footer',
      enter: motion('fade', 0),
    });
    const withLoose = tiny([PANEL, TITLE, loose]);
    expect(get(withLoose, 'krow0').centerX).toBe(true);
    expect(get(withLoose, 'krow1').centerX).toBeUndefined();
    // The card's content as a whole is no longer centred vertically.
    expect(get(withLoose, 'kroot').centerY).toBeUndefined();
  });

  it('makes the elements of a row at the same height one row, and the others rows below', () => {
    const pack = tiny([PANEL, TITLE, NAME]);
    expect(nodesOf(pack).filter((node) => String(node.id).startsWith('krow'))).toHaveLength(1);
    // Something beside the panel at its height joins its row; something below is a row of its own.
    const beside = element('beside', 'text', rect(1760, 400, 120, 40), {
      text: 'Beside',
      enter: motion('fade', 0),
    });
    const together = tiny([PANEL, TITLE, beside]);
    expect(nodesOf(together).filter((node) => String(node.id).startsWith('krow'))).toHaveLength(1);
    const below = element('below', 'text', rect(1760, 900, 120, 40), {
      text: 'Below',
      enter: motion('fade', 0),
    });
    expect(
      nodesOf(tiny([PANEL, TITLE, below])).filter((node) => String(node.id).startsWith('krow')),
    ).toHaveLength(2);
  });

  it('writes the entrance as the card’s time put through a cubic ease-out, in one variable for each delay and duration', () => {
    const pack = tiny([PANEL, TITLE, NAME, RANK, SIDE]);
    expect(pack.vars).toMatchObject({
      m100d480: 'ease((scene.time - 100) / 480, out-cubic)',
      m300d800: 'ease((scene.time - 300) / 800, out-cubic)',
    });
    expect(get(pack, 'ktitlegroup')).toMatchObject({
      opacity: 'var(--m100d480)',
      translate: [0, '(1 - var(--m100d480)) * 34'],
    });
    // A slide goes in from the side of the frame the element is on.
    expect(get(pack, 'ksidegroup').translate).toEqual(['(1 - var(--m400d480)) * 50', 0]);
    const left = element('left', 'text', rect(300, 420, 400, 40), {
      text: 'Left {player.level}',
      enter: motion('slide', 400),
    });
    expect(get(tiny([PANEL, TITLE, NAME, left]), 'kleftgroup').translate).toEqual([
      '-(1 - var(--m400d480)) * 50',
      0,
    ]);
    // The pack's settle is when the last entrance is done.
    expect(pack.scene!.settle).toBe(1100);
  });

  it('counts a number up by the same progress as its element appears', () => {
    const pack = tiny([PANEL, NAME, RANK]);
    const text = get(pack, 'kranktext');
    expect(text.text).toBe('{countUp(player.globalRank.text, var(--m300d800))}');
  });

  it('shares a long test between the elements that have it', () => {
    const a = element('a', 'text', rect(300, 250, 600, 60), {
      style: { size: 30 },
      text: '{player.globalRank} {player.countryRank}',
      enter: motion('rise', 0),
      requires: ['online', 'pp'],
    });
    const b = element('b', 'text', rect(300, 330, 600, 60), {
      style: { size: 30 },
      text: '{player.globalRank} {player.countryRank}',
      enter: motion('rise', 0),
      requires: ['online', 'pp'],
    });
    const pack = tiny([PANEL, a, b]);
    expect(get(pack, 'kagroup').visible).toBe('var(--t0)');
    expect(get(pack, 'kbgroup').visible).toBe('var(--t0)');
    expect(pack.vars!.t0).toBe(
      'scene.online and play.pp != null and player.globalRank.text != null and player.countryRank.text != null',
    );
  });

  it('shows a layout only while the parameter that chooses it says so', () => {
    const pack = cardPack({
      ...TINY,
      params: [
        {
          key: 'side',
          kind: 'enum',
          label: 'Side',
          default: 'a',
          choices: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
        },
      ],
      layouts: [
        { key: 'a', when: "var(--side) == 'a'", elements: [PANEL, TITLE] },
        { key: 'b', when: "var(--side) == 'b'", elements: [PANEL, TITLE] },
      ],
    });
    expect(get(pack, 'aroot').visible).toBe("var(--side) == 'a'");
    expect(get(pack, 'broot').visible).toBe("var(--side) == 'b'");
  });

  it('refuses a text tall enough to wrap, and a panel of nothing', () => {
    const tall = element('tall', 'text', rect(300, 250, 600, 200), {
      text: 'Tall',
      enter: motion('fade', 0),
    });
    expect(() => tiny([PANEL, tall])).toThrow(/wrap/);
    expect(() => tiny([PANEL])).toThrow(/holds nothing/);
  });
});

describe('the panels of the player cards', () => {
  it('are never so low that a theme’s largest corner radius would be held to a quarter of their height', () => {
    // A panel's corner radius is the theme's, at most 64; the drawing before held it to a quarter of
    // the panel's height, which only matters below 256 px.
    for (const [pack, elements] of [
      [PLAYER_CARD_CLASSIC, classicElements('center')],
      [PLAYER_CARD_CLASSIC, classicElements('left')],
      [PLAYER_CARD_COMPACT, compactElements()],
    ] as const) {
      const panel = elements.find((e) => e.type === 'panel')!;
      const content = elements.filter((e) => e !== panel);
      const margin = 50;
      // The lowest the panel gets is round its always-drawn content (the avatar and the name).
      const always = content.filter((e) => e.requires.length === 0 && e.option === undefined);
      const top = Math.min(...always.map((e) => e.rect.y));
      const bottom = Math.max(...always.map((e) => e.rect.y + e.rect.height));
      expect(bottom - top + 2 * margin, pack.id).toBeGreaterThanOrEqual(256);
    }
  });
});
