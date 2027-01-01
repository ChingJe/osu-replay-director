/**
 * The new cards as packs: sound, within the budgets the format has for a pack and the frame it
 * draws, settled when their entrances are done, drawn inside the frame and centred on what is
 * drawn of them, with their data missing or long, and showing the figures before the mods only
 * where the mods change them.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { contentBox } from '../src/style-packs/run/frame-fit.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  AUTO,
  HORIZONTAL_CARDS,
  OFFLINE,
  ONLINE,
  byId,
  cardFrame,
  placed,
  withoutOnline,
  lookOfCard,
} from './card-fixtures.ts';
import {
  FAILED,
  FAILED_PLACED,
  LONG_AND_WIDE,
  NO_PP_OR_STRAIN,
  statesOf,
  timeOf,
  withBestScores,
} from './card-pack-states.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';

/** The look of a pack: the last part of its id. */
const look = (manifest: StylePackManifest): LookId => lookOfPack(manifest.id)!;

/**
 * The px between the right edge of a cell's counts and the edge of the cell that its figures may
 * not pass, by look (the room each look's cell leaves for its counts).
 */
const ROOM_INSET: Record<LookId, number> = {
  arc: 26,
  block: 18,
  hairline: 22,
  arcade: 24,
  riso: 18,
  visor: 30,
  facet: 18,
};

/** The nodes of a frame without the plates of the second ink (the ids of a paper look end in `-ink`). */
function withoutInk(nodes: readonly FrameNode[]): FrameNode[] {
  return nodes
    .filter((node) => !/-ink(-bottom)?$/.test(node.id ?? ''))
    .map((node) =>
      node.type === 'group' ? { ...node, children: withoutInk(node.children) } : node,
    );
}

const themeOf = (manifest: StylePackManifest) => lookOfCard(manifest.id).theme;

/** The node counts, depth and longest expression of a pack's frame. */
function sizeOf(manifest: StylePackManifest): { nodes: number; depth: number; longest: number } {
  let nodes = 0;
  let depth = 0;
  let longest = 0;
  const measure = (text: string): void => {
    longest = Math.max(longest, text.length);
  };
  const strings = (value: unknown, key: string): void => {
    if (key === 'id' || key === 'type' || key === 'keyframes' || key === 'on') return;
    if (typeof value === 'string') {
      if (key === 'text') for (const part of value.matchAll(/\{([^}]*)\}/g)) measure(part[1]!);
      else measure(value);
    } else if (Array.isArray(value)) {
      for (const entry of value) strings(entry, key);
    } else if (typeof value === 'object' && value !== null) {
      for (const [name, entry] of Object.entries(value)) strings(entry, name);
    }
  };
  const walk = (node: StyleNode, level: number): void => {
    nodes++;
    depth = Math.max(depth, level);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'children') {
        for (const child of value as StyleNode[]) walk(child, level + 1);
      } else if (key === 'item') walk(value as StyleNode, level + 1);
      else strings(value, key);
    }
  };
  for (const node of manifest.root) walk(node, 1);
  for (const expression of Object.values(manifest.vars ?? {})) measure(expression);
  return { nodes, depth, longest };
}

/** Whether the card pack `id` (`builtin:<kind>.<look>`) is of a look printed on paper. */
function paperLook(id: string): boolean {
  const look = id.slice(id.lastIndexOf('.') + 1);
  return CARD_LOOKS.find((tokens) => tokens.id === look)?.paper.kind === 'paper';
}

describe('the new cards as packs', () => {
  it('are built-in packs and styles of their scene, the Arc ones listed first', () => {
    for (const manifest of CARD_MANIFESTS) {
      expect(BUILTIN_PACKS.map((entry) => entry.manifest.id)).toContain(manifest.id);
      expect(BUILTIN_STYLES.get(manifest.id)?.type, manifest.id).toBe(manifest.type);
    }
    expect(BUILTIN_STYLES.stylesOf('playerCard')[0]?.id).toBe('builtin:playerCard.arc');
    expect(BUILTIN_STYLES.stylesOf('beatmapCard')[0]?.id).toBe('builtin:beatmapCard.arc');
  });

  it('fit the budgets: 400 nodes, 56 variables, expressions of 400 characters, 12 levels, 15 of two plays', () => {
    for (const manifest of CARD_MANIFESTS) {
      const size = sizeOf(manifest);
      expect(size.nodes, manifest.id).toBeLessThanOrEqual(400);
      expect(Object.keys(manifest.vars ?? {}).length, manifest.id).toBeLessThanOrEqual(56);
      expect(size.longest, manifest.id).toBeLessThanOrEqual(400);
      expect(size.depth, manifest.id).toBeLessThanOrEqual(manifest.plays === 2 ? 15 : 12);
    }
  });

  it('enter by themselves and are done at their settle time, with a fade of 400 ms to choose', () => {
    for (const manifest of CARD_MANIFESTS) {
      expect(manifest.scene?.in, manifest.id).toBe(0);
      const fade = sceneTimingOf(
        { ...manifest, scene: manifest.scene! },
        new Map([['exit', 'fade']]),
      );
      expect([fade.out, fade.fade], manifest.id).toEqual([400, true]);
      expect(manifest.scene?.background, manifest.id).toEqual(
        lookOfCard(manifest.id).tokens.background,
      );
      expect(manifest.scene?.natural, manifest.id).toBe(manifest.type === 'results' ? 7000 : 4500);
    }
    // The last entrance of the player card is the highest month's dot, of the beatmap card the
    // chart, of the results the footer; the looks of a card share them.
    const settle = { playerCard: 2320, beatmapCard: 2150, results: 2200 };
    for (const manifest of HORIZONTAL_CARDS) {
      expect(manifest.scene?.settle, manifest.id).toBe(
        settle[manifest.type as keyof typeof settle],
      );
    }
  });

  it('draw the frame within budgets at the start, in the middle, settled and on the way out', () => {
    for (const manifest of CARD_MANIFESTS) {
      for (const state of statesOf(manifest)) {
        const time = timeOf(state, manifest);
        const frame = cardFrame(manifest, state, state.options, time, themeOf(manifest));
        const nodes = placed(frame);
        // A frame has as many nodes as the pack draws (the columns of the charts are many); the
        // pack's own limit on the shapes of a frame (2,000) is checked when it is installed.
        // Per look, so that a regression in the lighter ones is still seen.
        const limit = {
          arc: 400,
          hairline: 400,
          block: 700,
          arcade: 1100,
          riso: 1100,
          visor: 700,
          facet: 850,
        }[look(manifest)];
        expect(nodes.length, `${manifest.id} ${state.name}`).toBeLessThanOrEqual(limit);
        // Every picture, plate and line is drawn inside the card's frame.
        const { width, height } = manifest.box;
        for (const { node, x, y } of nodes) {
          if (node.type === 'group' || node.type === 'text' || node.width === 0) continue;
          const where = `${manifest.id} ${state.name} ${node.id}`;
          expect(x, where).toBeGreaterThanOrEqual(-0.01);
          expect(y, where).toBeGreaterThanOrEqual(-0.01);
          expect(x + node.width, where).toBeLessThanOrEqual(width + 0.01);
          expect(y + node.height, where).toBeLessThanOrEqual(height + 0.01);
        }
      }
    }
  });

  it('stay centred on what is drawn of them, whatever data they lack', () => {
    for (const manifest of HORIZONTAL_CARDS.filter((entry) => entry.type !== 'results')) {
      for (const state of statesOf(manifest)) {
        const time = timeOf(state, manifest);
        const frame = cardFrame(manifest, state, state.options, time, themeOf(manifest));
        const root = frame[0];
        const inside = contentBox(root?.type === 'group' ? root.children : []);
        expect(inside, `${manifest.id} ${state.name}`).not.toBeNull();
        expect(inside!.y + inside!.height / 2, `${manifest.id} ${state.name}`).toBeCloseTo(540, 0);
        // The second ink of a paper look is slipped beside its plates, to the right and below:
        // it counts for the vertical centring (the pack's own), and the paper is what is
        // centred across.
        const all = root?.type === 'group' ? root.children : [];
        const paper = contentBox(paperLook(manifest.id) ? withoutInk(all) : all)!;
        expect(paper.x + paper.width / 2, `${manifest.id} ${state.name}`).toBeCloseTo(960, 0);
      }
    }
  });
});

const arc = (kind: string): StylePackManifest =>
  CARD_MANIFESTS.find((manifest) => manifest.id === `builtin:${kind}.arc`)!;
const PLAYER = arc('playerCard');
const BEATMAP = arc('beatmapCard');
const RESULTS = arc('results');
const theme = themeOf(PLAYER);
const settled = (manifest: StylePackManifest, data: SceneData, options = {}): FrameNode[] =>
  cardFrame(manifest, data, options, manifest.scene!.settle!, theme);

describe('the player card', () => {
  it('is 412 px of panel under 212 px of banner with the osu! API, and a slim one without', () => {
    const online = settled(PLAYER, ONLINE);
    expect(byId(online, 'banner')?.node.height).toBe(212);
    expect(byId(online, 'panel-clip')?.node.height).toBe(412);
    // The rows stand where the card's design has them: badges, plays per month, the facts.
    expect(['badges-row', 'chart-row', 'facts-row'].map((id) => byId(online, id)?.y)).toEqual([
      462, 556, 790,
    ]);
    const offline = settled(PLAYER, OFFLINE);
    expect(byId(offline, 'banner-offline')?.node.height).toBe(236);
    expect(byId(offline, 'panel-offline-clip')?.node.height).toBe(78);
    expect(byId(offline, 'panel-clip')).toBeUndefined();
  });

  it('closes up round the rows that have no data, and leaves no panel when none has', () => {
    const noBadgesOrPlays = withoutOnline({ badges: true, monthlyPlays: true });
    const frame = settled(PLAYER, noBadgesOrPlays);
    expect(byId(frame, 'badges-row')).toBeUndefined();
    expect(byId(frame, 'chart-row')).toBeUndefined();
    // Padding above and below, and the facts' row.
    expect(byId(frame, 'panel-clip')?.node.height).toBe(22 + 48 + 14);
    const bare = settled(PLAYER, noBadgesOrPlays, { facts: false });
    expect(byId(bare, 'panel-clip')).toBeUndefined();
  });

  it('draws the player without the date for Auto and keeps the name within its room', () => {
    const auto = settled(PLAYER, AUTO);
    expect(byId(auto, 'off-played-label')).toBeUndefined();
    expect(byId(auto, 'off-played-at')).toBeUndefined();
    const long = settled(PLAYER, { ...ONLINE, player: { ...ONLINE.player, name: 'x'.repeat(40) } });
    const name = byId(long, 'name')!.node;
    // 40 characters share the row of the name and the rank (918 px); made smaller, not cut.
    expect(name.type === 'text' && name.textWidth).toBeLessThanOrEqual(918);
    expect(name.type === 'text' && name.shrink).toBeLessThan(1);
    expect(name.type === 'text' && name.shrinkBoth).toBe(true);
  });
});

describe('the beatmap card', () => {
  const ticks = (frame: FrameNode[]): string[] =>
    ['ar', 'od', 'cs', 'hp'].filter((field) => byId(frame, `bar-${field}-base`) !== undefined);

  const same = (): SceneData => ({
    ...ONLINE,
    beatmap: {
      ...ONLINE.beatmap,
      cs: 4,
      ar: 9,
      od: 8,
      hp: 6,
      bpm: { main: 180, min: 180, max: 180 },
      lengthMs: 192_600,
    },
    play: { ...ONLINE.play, mods: [] },
  });

  it('puts a tick at the value before the mods on the bars the mods change, and on no other', () => {
    expect(ticks(settled(BEATMAP, same()))).toEqual([]);
    expect(byId(settled(BEATMAP, same()), 'facts-bpm-1')).toBeUndefined();
    // The sample: DT makes AR and OD harder, and changes the bpm and the length.
    const dt = settled(BEATMAP, ONLINE);
    expect(ticks(dt)).toEqual(['ar', 'od']);
    expect(byId(dt, 'facts-bpm-1')).toBeDefined();
    expect(byId(dt, 'facts-length-1')).toBeDefined();
    // HR and EZ change all four.
    const hr = { ...same(), beatmap: { ...same().beatmap, cs: 5.2, ar: 9.9, od: 9.9, hp: 8.4 } };
    expect(ticks(settled(BEATMAP, hr))).toEqual(['ar', 'od', 'cs', 'hp']);
    const ez = { ...same(), beatmap: { ...same().beatmap, cs: 2, ar: 4.5, od: 4, hp: 3 } };
    expect(ticks(settled(BEATMAP, ez))).toEqual(['ar', 'od', 'cs', 'hp']);
  });

  it('places a tick where the value before the mods is on the bar', () => {
    const tick = byId(settled(BEATMAP, ONLINE), 'bar-ar-base')!;
    const track = byId(settled(BEATMAP, ONLINE), 'bar-ar-track')!;
    // AR 9 of 11 on a track of 526 px, the tick 4 px wide and centred on the value.
    expect(tick.x - track.x).toBeCloseTo((526 * 9) / 11 - 2, 1);
  });

  it('leaves out the chart without strain data, the website data without the API, and keeps long names in their room', () => {
    expect(byId(settled(BEATMAP, withoutOnline({ strains: true })), 'chart-row')).toBeUndefined();
    const offline = settled(BEATMAP, OFFLINE);
    for (const id of ['ranked', 'facts-favourites', 'facts-plays', 'facts-ranked']) {
      expect(byId(offline, id), id).toBeUndefined();
    }
    expect(byId(offline, 'facts-combo')).toBeDefined();
    const long = settled(BEATMAP, {
      ...ONLINE,
      beatmap: { ...ONLINE.beatmap, title: 'T'.repeat(80) },
    });
    const title = byId(long, 'title')!.node;
    expect(title.type === 'text' && title.textWidth).toBeLessThanOrEqual(700.01);
  });
});

describe('the date of the beatmap card', () => {
  /** The words drawn in the fact of the ranked date. */
  const wordsOf = (
    status: 'ranked' | 'approved' | 'qualified' | 'loved' | 'graveyard',
  ): string[] => {
    const data = {
      ...ONLINE,
      beatmap: { ...ONLINE.beatmap, online: { ...ONLINE.beatmap.online!, status } },
    };
    const found = byId(settled(BEATMAP, data), 'facts-ranked')!.node;
    const words: string[] = [];
    const walk = (node: FrameNode): void => {
      if (node.type === 'text') words.push(node.text);
      else if (node.type === 'group') node.children.forEach(walk);
    };
    walk(found);
    return words.filter((word) => /^[a-z]+$/.test(word));
  };

  it('labels the date by the status the map reached, not always ranked', () => {
    expect(wordsOf('ranked')).toEqual(['ranked']);
    expect(wordsOf('loved')).toEqual(['loved']);
    expect(wordsOf('qualified')).toEqual(['qualified']);
    expect(wordsOf('approved')).toEqual(['approved']);
    // A map that was ranked and later left the ranking keeps the date it was ranked on.
    expect(wordsOf('graveyard')).toEqual(['ranked']);
  });
});

describe('the place on the results card', () => {
  const title = (filter: string | null): string => {
    const data = {
      ...ONLINE,
      online: { ...ONLINE.online!, leaderboardRank: 2, leaderboardFilter: filter },
    } as SceneData;
    const node = byId(settled(RESULTS, data), 'rank-title')!.node;
    return node.type === 'text' ? node.text : '';
  };

  it('is a place on the map, or says which mods it is among when the board is filtered', () => {
    expect(title(null).toLowerCase()).toBe('this map');
    expect(title('HDDT').toLowerCase()).toBe('this map · hddt');
    expect(title('HDDT, DT').toLowerCase()).toBe('this map · hddt, dt');
  });
});

describe('the client on the offline player card', () => {
  const clientOf = (data: SceneData): string => {
    const node = byId(settled(PLAYER, data), 'client')?.node;
    return node?.type === 'text' ? node.text : '';
  };

  it('names the client of a play, and Auto as Auto', () => {
    expect(clientOf(OFFLINE)).toMatch(/^osu!/);
    expect(clientOf({ ...OFFLINE, play: { ...OFFLINE.play, auto: true } })).toBe('Auto');
    expect(clientOf({ ...AUTO, player: { ...AUTO.player, online: null } })).toBe('Auto');
  });
});

describe('the room the texts of the cards keep', () => {
  const textRight = (frame: FrameNode[], id: string): number => {
    const found = byId(frame, id)!;
    const node = found.node;
    if (node.type !== 'text') throw new Error(`${id} is not a text`);
    const left = node.align === 'right' ? found.x - node.textWidth : found.x;
    return left + node.textWidth;
  };
  const textLeft = (frame: FrameNode[], id: string): number => {
    const found = byId(frame, id)!;
    const node = found.node;
    if (node.type !== 'text') throw new Error(`${id} is not a text`);
    return node.align === 'right' ? found.x - node.textWidth : found.x;
  };

  it.each([
    ['code', 'country'],
    ['flag', 'flag-unit'],
  ])('the long name and its country %s end before a rank of seven digits', (countryAs, id) => {
    const frame = settled(PLAYER, LONG_AND_WIDE, { countryAs });
    const tag = byId(frame, id)!;
    expect(tag.x + tag.node.width).toBeLessThan(textLeft(frame, 'global-rank'));
    expect(textRight(frame, 'name')).toBeLessThan(tag.x);
  });

  it('the title, the artist and the mapper end before the stars and the ranked line', () => {
    const frame = settled(BEATMAP, LONG_AND_WIDE);
    // The plate of the stars is the text and 22 px either side.
    const plateLeft = textLeft(frame, 'stars-plate') - 22;
    expect(textRight(frame, 'title')).toBeLessThan(plateLeft);
    expect(textRight(frame, 'artist')).toBeLessThan(plateLeft);
    expect(textRight(frame, 'creator')).toBeLessThan(textLeft(frame, 'ranked-text'));
  });

  it('keeps the title, version and artist of an offline card inside its panel', () => {
    const state = statesOf(PLAYER).find((entry) => entry.name.includes('a long title and artist'))!;
    const frame = settled(PLAYER, state.data);
    expect(textRight(frame, 'np-artist')).toBeLessThanOrEqual(300 + 1320 - 30);
  });

  it('draws at most the mods that fit a row at the least size', () => {
    const state = statesOf(PLAYER).find((entry) => entry.name === '32 mods, settled')!;
    const frame = settled(PLAYER, state.data);
    const chips = placed(frame).filter((entry) => entry.node.id === 'mods-chip');
    expect(chips.length).toBe(Math.floor(600 / (2.7 * 17)));
    for (const chip of chips) expect(chip.x).toBeGreaterThanOrEqual(984 - 1);
  });
});

describe('the entrances of the cards', () => {
  it('start and last as the cards were designed, by the variables of their packs', () => {
    const progress = (delay: number, duration: number, easing = 'out-cubic'): string =>
      `ease((scene.time - ${delay}) / ${duration}, ${easing})`;
    expect(PLAYER.vars).toMatchObject({
      m0d560: progress(0, 560),
      m160d480: progress(160, 480),
      m240d520: progress(240, 520),
      m300d1100: progress(300, 1100),
      m520d520: progress(520, 520),
      m820d1200io: progress(820, 1200, 'cubic-bezier(0.65, 0, 0.35, 1)'),
      m1100d600: progress(1100, 600),
      m2020d300: progress(2020, 300),
    });
    expect(BEATMAP.vars).toMatchObject({
      m0d560: progress(0, 560),
      m160d480: progress(160, 480),
      m240d520: progress(240, 520),
      m320d900: progress(320, 900),
      m500d520: progress(500, 520),
      m1050d1100io: progress(1050, 1100, 'cubic-bezier(0.65, 0, 0.35, 1)'),
      m1300d600: progress(1300, 600),
    });
  });
});

describe('the results card', () => {
  const at = (data: SceneData, time: number, options = {}): FrameNode[] =>
    cardFrame(RESULTS, data, options, time, theme);
  const ids = (frame: FrameNode[]): Set<string> =>
    new Set(placed(frame).flatMap((entry) => (entry.node.id === null ? [] : [entry.node.id])));
  /** The title and the place of each row of the best scores in view. */
  const rows = (frame: FrameNode[]): Map<string, { y: number; opacity: number }> => {
    const found = new Map<string, { y: number; opacity: number }>();
    for (const entry of placed(frame)) {
      if (entry.node.id !== 'best-rows-row' && entry.node.id !== 'best-live-row') continue;
      const title = placed([entry.node]).find((inner) =>
        ['row-title', 'lit-title'].includes(inner.node.id ?? ''),
      )!;
      const text = title.node.type === 'text' ? title.node.text : '';
      found.set(text, { y: entry.y - 330, opacity: entry.node.opacity });
    }
    return found;
  };

  it('shows the best scores for a passed play that takes a place among them, and the difficulty otherwise', () => {
    const scores = ids(at(ONLINE, 2200));
    expect(scores.has('best-scores') && scores.has('left-scores')).toBe(true);
    expect(scores.has('left-graph')).toBe(false);
    for (const [name, data, options] of [
      ['failed without the API', { ...FAILED, online: null }, {}],
      ['Auto', AUTO, {}],
      ['without the API', OFFLINE, {}],
      ['the switch off', ONLINE, { topPlays: false }],
      [
        'no best scores known',
        { ...ONLINE, online: { ...ONLINE.online!, topPlays: [], topPlayIndex: null } },
        {},
      ],
    ] as const) {
      const other = ids(at(data as SceneData, 2200, options));
      expect(other.has('best-scores'), name).toBe(false);
      expect(other.has('left-graph'), name).toBe(true);
    }
  });

  it('shows the best scores from the first place, without this play, when it takes no place among them', () => {
    // A failed play, one the website would have given a place, and one that does not enter.
    for (const [name, data] of [
      ['failed', FAILED],
      ['failed with a place', FAILED_PLACED],
      ['no place', { ...ONLINE, online: { ...ONLINE.online!, topPlayIndex: null } }],
    ] as const) {
      const frame = at(
        name === 'failed with a place'
          ? { ...data, online: { ...data.online!, topPlayIndex: null } }
          : data,
        2200,
      );
      expect(ids(frame).has('best-scores'), name).toBe(true);
      expect(ids(frame).has('left-graph'), name).toBe(false);
      const shown = rows(frame);
      expect(shown.has('Velvet Horizon'), name).toBe(false);
      expect(shown.size, name).toBeGreaterThan(0);
      // The first of the player's best scores is at the top of the list, and nothing says "this play".
      const first = [...shown.values()].map((entry) => entry.y).sort((a, b) => a - b)[0];
      expect(first, name).toBe(42);
    }
    const names = placed(
      at({ ...ONLINE, online: { ...ONLINE.online!, topPlayIndex: null } }, 2200),
    );
    // Nothing says "this play": its label is not drawn at all.
    expect(names.some((entry) => entry.node.id === 'best-this')).toBe(false);
  });

  it('slides this play in at 1,700 ms: the rows below it move down a row and the last one fades out', () => {
    const before = rows(at(ONLINE, 1650));
    const after = rows(at(ONLINE, 2200));
    expect(before.has('Velvet Horizon')).toBe(false);
    const row = 58;
    // The fourth place is the play's: the rows from there down move down a row.
    expect(after.get('Velvet Horizon')?.y).toBe(42 + 3 * row);
    expect(after.get('Cinder & Salt')?.y).toBe(before.get('Cinder & Salt')!.y + row);
    expect(after.get('Northbound Echo')?.y).toBe(before.get('Northbound Echo')!.y);
    expect(before.get('Ember Signal')?.opacity).toBe(1);
    expect(after.get('Ember Signal')?.opacity).toBe(0);
    // Half way through the slide the rows are half a row down.
    const half = rows(at(ONLINE, 1700 + 225));
    expect(half.get('Cinder & Salt')!.y).toBeCloseTo(before.get('Cinder & Salt')!.y + row / 2, 0);
  });

  it('keeps this play in view as the first and the hundredth, and never lists a 101st', () => {
    for (const index of [0, 99]) {
      const frame = at(withBestScores(index), 2200);
      const shown = rows(frame);
      expect(shown.has('Velvet Horizon'), `${index}`).toBe(true);
      expect(shown.size, `${index}`).toBeLessThanOrEqual(10);
      expect(ids(frame).has('best-scores')).toBe(true);
      // No row that can be seen says a place above 100.
      const places = placed(frame)
        .filter(
          (entry) =>
            (entry.node.id === 'best-rows-row' || entry.node.id === 'best-live-row') &&
            entry.node.opacity > 0,
        )
        .flatMap((entry) => placed([entry.node]))
        .flatMap((inner) =>
          (inner.node.id === 'row-when' || inner.node.id === 'lit-when') &&
          inner.node.type === 'text'
            ? [inner.node.text]
            : [],
        );
      for (const text of places)
        expect(Number(/#(\d+)/.exec(text)![1]), `${index} ${text}`).toBeLessThanOrEqual(100);
    }
    // Before the insertion the old hundredth is still there, at the place it had.
    const before = at(withBestScores(99), 1500);
    expect(rows(before).size).toBeGreaterThan(0);
  });

  it('lights the row of this play and says its place', () => {
    const frame = at(ONLINE, 2200);
    const live = placed(frame).filter(
      (entry) => entry.node.id === 'lit-tint' || entry.node.id === 'lit-bar',
    );
    expect(live.length).toBe(2);
    const this_ = byId(frame, 'best-this')!.node;
    expect(this_.type === 'text' && this_.text).toBe('this play #4');
  });

  it('keeps the title and the version before the stars, and the plate of the pp the same width', () => {
    const frame = at(LONG_AND_WIDE, 2200);
    const plateLeft = (): number => {
      const found = byId(frame, 'stars-plate')!;
      const node = found.node;
      if (node.type !== 'text') throw new Error('not text');
      return found.x - node.textWidth - 16;
    };
    for (const id of ['title', 'version']) {
      const found = byId(frame, id)!;
      const node = found.node;
      expect(node.type === 'text' && found.x + node.textWidth, id).toBeLessThan(plateLeft());
    }
  });

  it('keeps the counts, the score and the combo within their columns with six-digit counts, in every look', () => {
    // A long map: counts of six digits, a score of ten and a combo of seven.
    const wide: SceneData = {
      ...ONLINE,
      play: {
        ...ONLINE.play,
        score: 2_147_483_647,
        maxCombo: 1_234_567,
        counts: { count300: 654_321, count100: 123_456, count50: 98_765, countMiss: 12_345 },
      },
      beatmap: { ...ONLINE.beatmap, maxCombo: 1_234_567 },
    };
    for (const manifest of HORIZONTAL_CARDS.filter((entry) => entry.type === 'results')) {
      // Measured on the bundled font files (Chromium canvas, 100 px): the widest digit and the
      // comma of the weight each look draws its figures in; not read from the look's tokens.
      const measured = {
        arc: { digit: 0.6, comma: 0.27 },
        arcade: { digit: 0.6, comma: 0.27 },
        block: { digit: 0.59, comma: 0.29 },
        hairline: { digit: 0.66, comma: 0.27 },
        riso: { digit: 0.6, comma: 0.26 },
        visor: { digit: 0.6, comma: 0.6 },
        facet: { digit: 0.67, comma: 0.29 },
      }[look(manifest)];
      const { digit, comma } = measured;
      /** The worst case of the look's number font: every digit the widest, in ems. */
      const ems = (text: string): number =>
        [...text].reduce((sum, c) => sum + (c === ',' ? comma : digit), 0);
      const sizes = (nodes: FrameNode[], id: string): number[] =>
        placed(nodes).flatMap((entry) =>
          entry.node.id === id && entry.node.type === 'text' ? [entry.node.size] : [],
        );
      const frame = cardFrame(manifest, wide, {}, manifest.scene!.settle!, themeOf(manifest));
      const cells = placed(frame).filter((entry) => entry.node.id === 'counts-cell');
      const counts = placed(frame).filter((entry) => entry.node.id === 'counts-count');
      expect(cells.length, manifest.id).toBe(4);
      expect(counts.length, manifest.id).toBe(4);
      const texts = counts.map((entry) => (entry.node.type === 'text' ? entry.node.text : ''));
      expect(texts, manifest.id).toEqual(['654,321', '123,456', '98,765', '12,345']);
      // One row of counts is one size, and the longest figure fits its cell.
      const wideSizes = sizes(frame, 'counts-count');
      expect(new Set(wideSizes).size, manifest.id).toBe(1);
      for (const [index, entry] of counts.entries()) {
        const node = entry.node;
        if (node.type !== 'text') throw new Error('a count is text');
        expect(ems(node.text) * node.size, `${manifest.id} ${node.text}`).toBeLessThanOrEqual(
          cells[index]!.node.width - 12,
        );
      }
      // Counts of up to three digits keep the size the look draws them in where they fit, and
      // every count of one to seven characters fits the room beside its cell's edge.
      const room = cells[0]!.node.width - ROOM_INSET[look(manifest)];
      const countSizes = (count: number): number => {
        const counts = { count300: count, count100: count, count50: count, countMiss: count };
        const data = { ...ONLINE, play: { ...ONLINE.play, counts } };
        const row = sizes(
          cardFrame(manifest, data, {}, manifest.scene!.settle!, themeOf(manifest)),
          'counts-count',
        );
        expect(new Set(row).size, manifest.id).toBe(1);
        return row[0]!;
      };
      const base = countSizes(9);
      for (const count of [9, 99, 999, 9_999, 99_999, 999_999, 9_999_999]) {
        const label = `${manifest.id} ${count.toLocaleString('en-US')}`;
        const size = countSizes(count);
        const expected = Math.min(base, room / ems(count.toLocaleString('en-US')));
        expect(size, label).toBeCloseTo(expected, 1);
        expect(ems(count.toLocaleString('en-US')) * size, label).toBeLessThanOrEqual(room + 0.01);
      }
      expect(wideSizes[0]!, manifest.id).toBeLessThan(base);
      // A typical score and combo are not changed either.
      const normal = cardFrame(manifest, ONLINE, {}, manifest.scene!.settle!, themeOf(manifest));
      expect(sizes(normal, 'score'), manifest.id).toEqual([64]);
      expect(sizes(normal, 'combo'), manifest.id).toEqual([40]);
      const text = (id: string, nodes: FrameNode[]) => {
        const node = byId(nodes, id)!.node;
        return node.type === 'text' ? node : null;
      };
      // The score stays within the column of 400 and the combo line within 370.
      expect(
        ems(text('score', frame)!.text) * text('score', frame)!.size,
        manifest.id,
      ).toBeLessThanOrEqual(400);
      const combo = text('combo', frame)!;
      const full = text('combo-full', frame)!;
      expect((ems(combo.text) + ems(full.text)) * combo.size + 10, manifest.id).toBeLessThanOrEqual(
        370,
      );
    }
  });

  it('keeps the plate of the pp the same width while it counts, in every look', () => {
    for (const manifest of HORIZONTAL_CARDS.filter((entry) => entry.type === 'results')) {
      const width = (time: number): number | undefined => {
        const frame = cardFrame(manifest, ONLINE, {}, time, themeOf(manifest));
        return (byId(frame, 'pp-gem') ?? byId(frame, 'pp-label'))?.node.width;
      };
      expect(width(640), manifest.id).toBe(width(2200));
      expect(width(640), manifest.id).toBeGreaterThan(0);
    }
  });

  it('writes the stars of a look without plates in the text colour, at any rating', () => {
    const high = { ...ONLINE, beatmap: { ...ONLINE.beatmap, stars: 9.63 } };
    for (const id of ['results.hairline', 'beatmapCard.hairline']) {
      const manifest = CARD_MANIFESTS.find((entry) => entry.id === `builtin:${id}`)!;
      const frame = cardFrame(manifest, high, {}, manifest.scene!.settle!, themeOf(manifest));
      const number = byId(frame, 'rating-number')!.node;
      expect(number.type === 'text' && number.text, id).toBe('★ 9.63');
      // The text colour of the Hairline theme, not the star colour.
      expect(
        number.type === 'text' && [number.colour.r, number.colour.g, number.colour.b],
        id,
      ).toEqual([0xf2, 0xef, 0xe8]);
    }
  });

  it('draws the flashlight layer only for a play that has flashlight', () => {
    const layer = (data: SceneData): boolean => byId(at(data, 2200), 'skills-layer0') !== undefined;
    expect(layer(ONLINE)).toBe(false);
    const strains = ONLINE.beatmap.strains!;
    const withFlashlight = {
      ...ONLINE,
      beatmap: {
        ...ONLINE.beatmap,
        strains: {
          ...strains,
          skills: { ...strains.skills, flashlight: strains.skills.aim!.map(() => 0.1) },
        },
      },
    } as SceneData;
    expect(layer(withFlashlight)).toBe(true);
  });

  it('draws the letter of the Arcade grade on a hard shadow of 8 px', () => {
    const arcade = CARD_MANIFESTS.find((entry) => entry.id === 'builtin:results.arcade')!;
    const frame = cardFrame(arcade, ONLINE, {}, 2200, themeOf(arcade));
    const letter = byId(frame, 'grade-letter')!.node;
    expect(letter.type === 'text' && letter.shadow?.x).toBe(8);
    expect(letter.type === 'text' && letter.shadow?.y).toBe(8);
  });

  it('titles the charts in italic for Arc and as captions in the other looks', () => {
    for (const manifest of HORIZONTAL_CARDS.filter((entry) => entry.type !== 'results')) {
      const title = byId(
        cardFrame(manifest, ONLINE, {}, 2400, themeOf(manifest)),
        'chart-title',
      )!.node;
      if (title.type !== 'text') throw new Error('not text');
      expect(title.italic === true, manifest.id).toBe(look(manifest) === 'arc');
      expect(title.uppercase, manifest.id).toBe(
        look(manifest) !== 'arc' && themeOf(manifest).text.uppercaseLabels,
      );
    }
  });

  it('draws the Arcade panel with its lower right corner cut exactly, leaving no gap', () => {
    const arcade = CARD_MANIFESTS.find((entry) => entry.id === 'builtin:playerCard.arcade')!;
    const frame = cardFrame(arcade, ONLINE, {}, arcade.scene!.settle!, themeOf(arcade));
    const clip = byId(frame, 'panel-clip')!;
    const plate = byId(frame, 'panel-plate')!;
    const strip = byId(frame, 'panel-strip')!;
    const corner = byId(frame, 'panel-corner')!;
    if (corner.node.type !== 'polygon') throw new Error('the corner is not a polygon');
    const cut = corner.node.points[2]!;
    expect(cut).toBeGreaterThan(0);
    // Two rectangles and a triangle: the plate to the cut, the strip under it up to the corner,
    // and the slant, whose points run from the strip's right end down to the plate's foot.
    expect(corner.node.points).toEqual([0, 0, cut, 0, 0, cut]);
    expect(plate.x).toBe(clip.x);
    expect(plate.y).toBe(clip.y);
    expect(plate.node.width).toBe(clip.node.width);
    expect(strip.x).toBe(plate.x);
    expect(strip.y).toBe(plate.y + plate.node.height);
    expect(strip.node.width).toBe(clip.node.width - cut);
    expect(strip.y + strip.node.height).toBe(clip.y + clip.node.height);
    expect(corner.x).toBe(strip.x + strip.node.width);
    expect(corner.y).toBe(strip.y);
    expect(corner.x + cut).toBe(clip.x + clip.node.width);
    expect(corner.y + cut).toBe(clip.y + clip.node.height);
  });

  it('has no previous first place row, and the rank alone when it is first', () => {
    const settled = ids(at(ONLINE, 2200));
    expect(settled.has('rank')).toBe(true);
    for (const id of ['previous', 'previous-title', 'previous-line']) {
      expect(settled.has(id), id).toBe(false);
    }
    const unplaced = ids(
      at({ ...ONLINE, online: { ...ONLINE.online!, leaderboardRank: null } } as SceneData, 2200),
    );
    expect(unplaced.has('rank')).toBe(false);
  });

  it('draws a failed play with where it stopped, FAILED and no pp, and Auto with its own line', () => {
    const failed = ids(at({ ...FAILED, online: null }, 2200));
    for (const id of ['failed-title', 'failed-share', 'graph-stop', 'failed-label', 'failed-at']) {
      expect(failed.has(id), id).toBe(true);
    }
    for (const id of ['pp-label', 'best-scores']) expect(failed.has(id), id).toBe(false);
    const auto = ids(at(AUTO, 2200));
    expect(auto.has('cursor-arrow') && auto.has('player-client')).toBe(true);
    expect(auto.has('result-avatar-base') || auto.has('player-line')).toBe(false);
    expect(auto.has('pp-ss') && auto.has('pp-label')).toBe(true);
  });

  it('writes the player line from the pieces that exist, and names Auto as Auto', () => {
    const lineOf = (data: SceneData, id: string): string => {
      const node = byId(at(data, 2200), id)?.node;
      return node?.type === 'text' ? node.text : '';
    };
    const withUser = (change: object) =>
      ({
        ...ONLINE,
        player: { ...ONLINE.player, online: { ...ONLINE.player.online!, ...change } },
      }) as SceneData;
    // A player with no rank (inactive) keeps the pp, and a player with no pp the rank.
    expect(lineOf(ONLINE, 'player-line')).toMatch(/^#[\d,]+ · [\d,]+pp$/);
    expect(lineOf(withUser({ globalRank: null }), 'player-line')).toMatch(/^[\d,]+pp$/);
    expect(lineOf(withUser({ pp: null }), 'player-line')).toMatch(/^#[\d,]+$/);
    // Auto is not a play of a client.
    expect(lineOf(AUTO, 'player-client')).toMatch(/^Auto · /);
    expect(lineOf(AUTO, 'player-client')).not.toMatch(/osu!/);
  });

  it('leaves out what has no data: the chart without strain, the pp row without pp', () => {
    const bare = ids(at(NO_PP_OR_STRAIN, 2200));
    expect(bare.has('graph-chart')).toBe(false);
    expect(bare.has('pp-label') || bare.has('failed-label')).toBe(false);
    expect(bare.has('score') && bare.has('counts')).toBe(true);
  });

  it('times the insertion and the footer as designed', () => {
    expect(RESULTS.vars).toMatchObject({
      m1700d450io: 'ease((scene.time - 1700) / 450, cubic-bezier(0.65, 0, 0.35, 1))',
      m1600d600: 'ease((scene.time - 1600) / 600, out-cubic)',
      m220d560: 'ease((scene.time - 220) / 560, out-cubic)',
    });
  });
});

describe('every card in every state', () => {
  it('draws no text with an expression left in it', () => {
    for (const manifest of CARD_MANIFESTS) {
      for (const state of statesOf(manifest)) {
        const time = timeOf(state, manifest);
        const frame = cardFrame(manifest, state, state.options, time, themeOf(manifest));
        for (const { node } of placed(frame)) {
          if (node.type !== 'text') continue;
          const where = `${manifest.id} ${state.name} ${node.id}`;
          // The names of the data may have braces (a title does); they are drawn as they are.
          const data = state.data;
          let text = node.text;
          for (const own of [data.beatmap.title, data.beatmap.artist, data.beatmap.version]) {
            text = text.replaceAll(own, '');
          }
          expect(text, where).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it('draws a title with braces as it is', () => {
    const state = statesOf(RESULTS).find((entry) => entry.name === 'a title with braces, settled')!;
    const frame = cardFrame(RESULTS, state, state.options, 2200, theme);
    const title = byId(frame, 'title')!.node;
    expect(title.type === 'text' && title.text).toBe('Song {x} Mix');
  });

  it('draws the counts of the pp label as a number', () => {
    const frame = cardFrame(RESULTS, ONLINE, {}, RESULTS.scene!.settle!, theme);
    const text = byId(frame, 'pp-label-text')!.node;
    expect(text.type === 'text' && text.text).toBe('584pp');
  });
});
