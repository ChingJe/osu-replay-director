import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { shapeOfLayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, RectFrame } from '../src/style-packs/run/frame-types.ts';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { REFERENCE_FRAMES } from '../src/styles/reference-frame.ts';
import type { LayoutRect } from '../src/styles/reference-frame.ts';
import { verticalStyleOf } from '../src/styles/style-shape.ts';
import { isUnlisted } from '../src/styles/unlisted.ts';
import { shapeBounds, strays } from '../src/style-folders/shape-bounds.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { AUTO, OFFLINE, ONLINE, byId, cardFrame, placed } from './card-fixtures.ts';
import { lookCases } from './look-cases.ts';
import { TIME } from '../src/style-folders/hud-states.ts';
import { frameIn, longBoard } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { VERTICAL_LOOKS as LOOKS } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const VERTICAL = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
  ({ orientation }) => orientation === 'vertical',
);
/** The styles for a project of one play. */
const OF_ONE_PLAY = VERTICAL.filter((style) => !isUnlisted(style) && style.plays === undefined);
const pack = (id: string): StylePackManifest =>
  VERTICAL.find((manifest) => manifest.id === `builtin:${id}`)!;

const texts = (nodes: readonly FrameNode[]): Record<string, string> =>
  Object.fromEntries(
    placed(nodes).flatMap(({ node }) =>
      node.type === 'text' && node.opacity > 0 && node.id !== null ? [[node.id, node.text]] : [],
    ),
  );

/** What some looks draw again for vertical videos, between the keys and the hit error. */
const MORE: Readonly<Partial<Record<LookId, readonly string[]>>> = {
  arc: ['accuracy'],
  hairline: ['health', 'accuracy', 'strainGraph'],
  arcade: ['accuracy'],
  riso: ['accuracy'],
  visor: ['health', 'accuracy', 'strainGraph'],
};

const themeOf = (look: LookId) => BUILTIN_THEMES[themeIdOfLook(look)];
const ARC_THEME = themeOf('arc');

describe('the vertical styles of the looks', () => {
  it('are of eight elements and two cards, and of what some looks draw again, found from the horizontal ones', () => {
    const elements = ['mapInfo', 'playerInfo', 'combo', 'pp', 'leaderboard', 'judgements', 'keys'];
    const of = (look: LookId, types: readonly string[]) =>
      types.map((type) => `builtin:${type}.${look}-vertical`);
    const drawnBy = (look: LookId) => [...elements, ...(MORE[look] ?? []), 'hitError'];
    expect(OF_ONE_PLAY.map(({ id }) => id)).toEqual([
      ...LOOKS.flatMap((look) => of(look, drawnBy(look))),
      ...LOOKS.flatMap((look) => of(look, ['beatmapCard', 'results'])),
    ]);
    for (const look of LOOKS)
      for (const id of [...drawnBy(look), 'results'])
        expect(verticalStyleOf(BUILTIN_STYLES, `builtin:${id}.${look}`)?.id).toBe(
          `builtin:${id}.${look}-vertical`,
        );
    for (const id of [
      'combo.arc-track',
      'combo.riso-track',
      'leaderboard.arc-chase',
      'leaderboard.block-chase',
    ])
      expect(verticalStyleOf(BUILTIN_STYLES, `builtin:${id}`)?.id).toBe(
        `builtin:${id.split('-')[0]}-vertical`,
      );
  });

  it('stand in the vertical frame', () => {
    for (const { id, box, place } of VERTICAL) {
      const own = { ...place, width: box.width, height: box.height };
      expect(within(own, REFERENCE_FRAMES.vertical), id).toBe(true);
    }
  });
});

function within(box: LayoutRect, room: LayoutRect): boolean {
  return (
    box.x >= room.x &&
    box.y >= room.y &&
    box.x + box.width <= room.x + room.width &&
    box.y + box.height <= room.y + room.height
  );
}

describe('every vertical style, in every state', () => {
  const cases = lookCases().filter(({ pack: id }) => id.endsWith('-vertical'));

  it('is looked at with ordinary and extreme data', () => {
    expect(new Set(cases.map((found) => found.pack)).size).toBe(VERTICAL.length);
    for (const { id } of VERTICAL) {
      const tiers = cases.filter((found) => found.pack === id).map(({ tier }) => tier);
      expect(new Set(tiers), id).toEqual(new Set(['ordinary', 'extreme']));
    }
  });

  it.each([
    ['fixed-width', MEASURER],
    ['pessimistic', PESSIMISTIC_MEASURER],
  ] as const)('has its texts in its box, none over another (%s)', (_, measurer) => {
    const found = cases.flatMap((entry) => {
      const { violations } = checkTextBoxes(entry.frame(measurer, entry.moments[0]!), entry.box);
      return (
        violations
          // Riso prints its grade in both inks.
          .filter(({ a, b }) => a !== `${b}-ink`)
          .map(
            ({ rule, a, b, detail }) => `${entry.pack} ${entry.where}: ${rule} ${a} ${b} ${detail}`,
          )
      );
    });
    expect(found).toEqual([]);
  });

  it('has its shapes in its box', () => {
    const found = cases.flatMap((entry) =>
      strays(entry.box, entry.frame(MEASURER, entry.moments[0]!)).map(
        (stray) => `${entry.pack} ${entry.where}: ${stray}`,
      ),
    );
    expect(found).toEqual([]);
  });
});

describe('the vertical styles of Visor, which have no plates', () => {
  const luminance = ({ r, g, b }: { r: number; g: number; b: number }): number => {
    const [red, green, blue] = [r, g, b].map((channel) => {
      const share = channel / 255;
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };

  it('have every text in an opaque edge it is read against on any background', () => {
    // These draw as the horizontal styles do, with the thinner edge of their small texts.
    const borrowed = /:(accuracy|health|strainGraph)\./u;
    const cases = lookCases().filter(({ pack: id }) =>
      /(?<!Card|hitError)\.visor-vertical$/u.test(id),
    );
    let seen = 0;
    // The initial stands on the plate of the picture that is missing.
    for (const entry of cases) {
      for (const { node } of placed(entry.frame(MEASURER, entry.moments[0]!))) {
        if (node.type !== 'text' || node.text === '' || node.id === 'initial') continue;
        const { outline, colour } = node;
        const where = `${entry.pack} ${entry.where}: ${node.id}`;
        expect(outline?.width, where).toBeGreaterThanOrEqual(borrowed.test(entry.pack) ? 1 : 3);
        expect(outline!.colour.a, where).toBe(1);
        const [light, dark] = [colour, outline!.colour].map((ink) => luminance(ink!) + 0.05);
        expect(light! / dark!, where).toBeGreaterThanOrEqual(4.5);
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
});

/** What the board of `look` says for the play at `place` (0 is first) of three scores. */
function boardOf(
  look: LookId,
  place: number,
  state: Partial<PackState> = {},
): Record<string, string> {
  const rows = longBoard(3, place).map((row) => (row.live === true ? { ...row, pp: 650 } : row));
  const values = {
    pp: 650,
    score: 9_000_000,
    'leaderboard.rows': rows,
    'leaderboard.order': 'pp',
    ...state.values,
  };
  return texts(
    frameIn(
      pack(`leaderboard.${look}-vertical`),
      { name: 'board', ...state, values },
      themeOf(look),
    ),
  );
}

describe.each(LOOKS)('the place on the leaderboard of %s', (look) => {
  const theme = themeOf(look);
  const unit = look === 'block' ? ' PP' : 'pp';
  const board = (place: number, state?: Partial<PackState>) => boardOf(look, place, state);

  it('is over the gap to the next place and who holds it', () => {
    expect(board(2)).toEqual({ rank: '#3', gap: '49', 'gap-unit': unit, rival: 'Rival 2' });
  });

  it('says how far a play that is first is ahead, and of whom', () => {
    expect(board(0)).toEqual({ rank: '#1', gap: '52', 'gap-unit': unit, rival: 'Rival 1' });
  });

  it('says who is behind a play that is first past the break of a place not known', () => {
    const rows = longBoard(3, 0, false);
    expect(board(0, { values: { 'leaderboard.rows': rows } })).toMatchObject({
      rank: '—',
      rival: 'Rival 1',
    });
  });

  it('says only the place of a play that is alone', () => {
    const rows = longBoard(1, 0).filter((row) => row.live === true);
    expect(board(0, { values: { 'leaderboard.rows': rows } })).toEqual({ rank: '#1' });
  });

  it('keeps the name when the pp is not known, and says a place below the list as a dash', () => {
    expect(board(2, { values: { pp: null } })).toEqual({ rank: '#3', rival: 'Rival 2' });
    expect(board(2, { values: { 'leaderboard.rows': longBoard(3, 3, false) } })).toMatchObject({
      rank: '—',
      rival: 'Rival 3',
    });
  });

  it.each([
    ['fixed-width', MEASURER],
    ['pessimistic', PESSIMISTIC_MEASURER],
    ['real', fontMeasurer(theme.fonts)],
  ] as const)('has room for the widest name beside the longest gap (%s)', (_, measurer) => {
    const wide = 'W'.repeat(15);
    for (const place of [0, 1]) {
      for (const order of ['pp', 'score']) {
        const rows = longBoard(3, place).map((row) =>
          row.live === true ? row : { ...row, name: wide, pp: 1399.9, score: 2_147_483_647 },
        );
        const values = {
          pp: 0,
          score: 0,
          'leaderboard.rows': rows,
          'leaderboard.order': order,
        };
        const manifest = pack(`leaderboard.${look}-vertical`);
        const frame = frameIn(manifest, { name: 'wide', values, measurer }, theme);
        expect(texts(frame).rival).toBe(wide);
        // A name is made smaller rather than cut, also past what the checker calls readable.
        const { violations } = checkTextBoxes(frame, manifest.box, measurer);
        expect(violations.filter(({ rule }) => rule !== 'squashed')).toEqual([]);
      }
    }
  });

  it('writes the gap of a leaderboard by score without a unit, a long one shortened', () => {
    const by = (score: number) => board(2, { values: { 'leaderboard.order': 'score', score } });
    expect(by(9_000_000)).toEqual({ rank: '#3', gap: '64,770', rival: 'Rival 2' });
    expect(by(4_064_770)).toEqual({ rank: '#3', gap: '5.00M', rival: 'Rival 2' });
  });

  it('writes a gap in score short from 999,999.5 on, with two decimals', () => {
    // The row above the play has 9,064,770.
    const gap = (score: number) =>
      board(2, { values: { 'leaderboard.order': 'score', score } }).gap;
    expect(gap(8_064_771)).toBe('999,999');
    expect(gap(8_064_770)).toBe('1.00M');
  });

  it('draws nothing without a leaderboard', () => {
    expect(board(2, { values: { 'leaderboard.rows': null } })).toEqual({});
  });

  it('flashes and slides while the play passes a row, and rests after', () => {
    const at = (since: number) =>
      placed(
        frameIn(
          pack(`leaderboard.${look}-vertical`),
          {
            name: 'passing',
            values: { 'leaderboard.rows': longBoard(40, 25) },
            places: [
              [Number.NEGATIVE_INFINITY, 26],
              [TIME - since, 25],
            ],
          },
          theme,
        ),
      ).filter(({ node }) => node.id === 'flash');
    expect(at(150)).toHaveLength(1);
    expect(at(5000)).toEqual([]);
  });
});

describe.each(LOOKS)('the place on the leaderboard of %s while it changes', (look) => {
  const theme = themeOf(look);
  const manifest = pack(`leaderboard.${look}-vertical`);
  type Change = [time: number, place: number, known?: boolean];
  const changes: [string, number, Change[]][] = [
    [
      'to the first place',
      50,
      [
        [0, 1],
        [TIME, 0],
      ],
    ],
    [
      'from the first place',
      50,
      [
        [0, 0],
        [TIME, 1],
      ],
    ],
    [
      'from the third place to the first',
      50,
      [
        [0, 2],
        [TIME, 0],
      ],
    ],
    [
      'from the first place to the third',
      50,
      [
        [0, 0],
        [TIME, 2],
      ],
    ],
    [
      'to the first place and back at once',
      50,
      [
        [0, 1],
        [TIME, 0],
        [TIME + 150, 1],
      ],
    ],
    [
      'to the first place of two',
      1,
      [
        [0, 1],
        [TIME, 0],
      ],
    ],
    [
      'from under the list',
      50,
      [
        [0, 50, false],
        [TIME, 49],
      ],
    ],
    [
      'from under the list to the first place',
      50,
      [
        [0, 50, false],
        [TIME, 0],
      ],
    ],
    [
      'from under a list of one to the first place',
      1,
      [
        [0, 1, false],
        [TIME, 0],
      ],
    ],
    [
      'from under a list of two to the first place',
      2,
      [
        [0, 2, false],
        [TIME, 0],
      ],
    ],
  ];

  describe.each(changes)('%s', (_name, others, places) => {
    const at = (time: number, measurer = MEASURER) => {
      const [, place, known = true] = places.findLast(([from]) => from <= time)!;
      const values = {
        pp: 650,
        'leaderboard.rows': longBoard(others, place, known),
        'leaderboard.order': 'pp',
      };
      return frameIn(
        manifest,
        {
          name: 'changing',
          values,
          measurer,
          places: () =>
            new PlaceTimeline(
              places.map(([from, own, isKnown = true], index) => ({
                time: index === 0 ? Number.NEGATIVE_INFINITY : from,
                place: own,
                known: isKnown,
              })),
            ),
        },
        theme,
        time,
      );
    };
    const times = Array.from({ length: 100 }, (_, frame) => TIME - 50 + (frame * 1000) / 60);

    it('never writes one row over another, nor two at once', () => {
      for (const time of times) {
        for (const measurer of [MEASURER, PESSIMISTIC_MEASURER]) {
          const frame = at(time, measurer);
          const { violations } = checkTextBoxes(frame, manifest.box);
          const over = violations.filter(({ rule }) => rule === 'same-row' || rule === 'stacked');
          expect(over, `${time - TIME} ms`).toEqual([]);
          const clear = placed(frame).filter(({ node }) => node.id === 'row' && node.opacity > 0.5);
          expect(clear.length, `${time - TIME} ms`).toBeLessThanOrEqual(1);
        }
      }
    });

    it('lets no row that is seen jump', () => {
      const rows = (time: number) =>
        new Map(
          placed(at(time)).flatMap(({ node, y }): [string, { y: number; opacity: number }][] => {
            if (node.type !== 'group' || node.id !== 'row') return [];
            const name = placed([node]).find((child) => child.node.id === 'rival')!.node;
            return [[(name as { text: string }).text, { y, opacity: node.opacity }]];
          }),
        );
      const close = Array.from({ length: 240 }, (_, step) => TIME - 10 + step * 2);
      let before = rows(close[0]!);
      for (const time of close.slice(1)) {
        const now = rows(time);
        for (const name of new Set([...before.keys(), ...now.keys()])) {
          const [was, is] = [before.get(name), now.get(name)];
          const step = Math.abs((is?.opacity ?? 0) - (was?.opacity ?? 0));
          expect(step, `${name} at ${time - TIME} ms`).toBeLessThan(0.5);
          if (was === undefined || is === undefined || was.opacity * is.opacity < 0.25) continue;
          expect(Math.abs(is.y - was.y), `${name} at ${time - TIME} ms`).toBeLessThan(20);
        }
        before = now;
      }
    });

    it('is the same frame when the video goes back to it', () => {
      const forth = times.map((time) => JSON.stringify(at(time)));
      const back = times.toReversed().map((time) => JSON.stringify(at(time)));
      expect(back.toReversed()).toEqual(forth);
    });
  });
});

describe.each(LOOKS)('the song at the top of %s', (look) => {
  it('has the stars of the whole beatmap from the first frame, as the beatmap card has', () => {
    const values = { stars: 0, 'stars.text': '0.00', 'beatmap.stars.text': '6.78' };
    const frame = frameIn(
      pack(`mapInfo.${look}-vertical`),
      { name: 'start', values },
      themeOf(look),
    );
    expect(texts(frame).stars).toBe('6.78');
  });
});

describe('the vertical beatmap card', () => {
  it.each(['arc', 'block', 'arcade', 'facet'] as const)(
    'has an opaque plate in the colour its surface has over black in %s',
    (look) => {
      const theme = themeOf(look);
      const manifest = pack(`beatmapCard.${look}-vertical`);
      const nodes = cardFrame(manifest, ONLINE, {}, manifest.scene!.natural / 2, theme);
      const { fill } = byId(nodes, 'plate-fill')!.node as RectFrame;
      const { surface, surfaceAlpha } = theme.colours;
      const over = (from: number) =>
        Number.parseInt(surface.slice(from, from + 2), 16) * surfaceAlpha;
      const [r, g, b] = [1, 3, 5].map((from) => expect.closeTo(over(from), 0));
      expect(fill).toEqual({ kind: 'colour', r, g, b, a: 1 });
    },
  );
});

describe('the counters', () => {
  it('put the number in the middle of the plate when there is no second line', () => {
    const baseline = (id: string, state: Partial<PackState>): number =>
      byId(frameIn(pack(id), { name: 'counter', ...state }, ARC_THEME), 'value')!.y;
    const combo = baseline('combo.arc-vertical', { params: { max: false } });
    expect(combo).toBeGreaterThan(baseline('combo.arc-vertical', {}) + 10);
    const pp = baseline('pp.arc-vertical', { params: { fc: false } });
    expect(pp).toBeGreaterThan(baseline('pp.arc-vertical', {}) + 10);
    expect(baseline('pp.arc-vertical', { values: { 'pp.fcNow': null } })).toBe(pp);
  });

  it('write a dash for a pp that is not known', () => {
    const { value } = texts(
      frameIn(pack('pp.arc-vertical'), { name: 'none', values: { pp: null } }, ARC_THEME),
    );
    expect(value).toBe('—');
  });
});

describe.each(LOOKS)('the vertical results card of %s', (look) => {
  const manifest = pack(`results.${look}-vertical`);
  const frame = (data = ONLINE, options = {}) =>
    cardFrame(manifest, data, options, manifest.scene!.natural, themeOf(look));
  const failed = {
    ...ONLINE,
    play: {
      ...ONLINE.play,
      grade: 'F' as const,
      failed: { atMs: 62_000, fraction: 0.4 },
    },
  };

  it('says FAILED and when in place of the pp, with the grade F', () => {
    const said = texts(frame(failed));
    expect(said).toMatchObject({ failed: 'FAILED', 'grade-letter': 'F' });
    expect(said['failed-at']).toMatch(/^at /u);
    expect(said).not.toHaveProperty('pp');
    const passed = texts(frame());
    expect(passed).not.toHaveProperty('failed');
    expect(passed).toMatchObject({ pp: '584', 'pp-unit': 'pp', place: '#1' });
  });

  it('says who played without the osu! API, and Auto', () => {
    expect(texts(frame(OFFLINE))['player-played']).toMatch(/^played /u);
    const auto = texts(frame(AUTO));
    expect(auto['pp-unit']).toBe('SS pp');
    expect(auto).not.toHaveProperty('place');
    // The website's data can be there: the beatmap has a leaderboard, and Auto is not on it.
    const { online } = ONLINE;
    expect(texts(frame({ ...AUTO, online }))).not.toHaveProperty('place');
  });

  it('writes a dash and no unit for a pp that is not known', () => {
    const said = texts(frame({ ...ONLINE, play: { ...ONLINE.play, pp: null } }));
    expect(said.pp).toBe('—');
    expect(said).not.toHaveProperty('pp-unit');
  });

  it('leaves the room over the grade, where the tag of a whole result goes, empty', () => {
    // Facet's tag stands higher than the others', clear of the claw over its grade.
    const [y0, y1] = look === 'facet' ? [220, 270] : [230, 282];
    const tag = { x0: 400, y0, x1: 680, y1 };
    const inTag = shapeBounds(frame())
      .filter(({ id }) => id !== 'veil')
      .filter(({ x0, y0, x1, y1 }) => x0 < tag.x1 && x1 > tag.x0 && y0 < tag.y1 && y1 > tag.y0);
    expect(inTag).toEqual([]);
    const { texts: written } = checkTextBoxes(frame(), manifest.box);
    // The letter's box is the font's, higher than the letter.
    for (const text of written.filter(({ id }) => id !== 'grade-letter'))
      expect(text.y0, text.text).toBeGreaterThan(tag.y1);
  });
});

describe('the grade of the vertical results card of Arc', () => {
  const manifest = pack('results.arc-vertical');

  it('grows its ring to the accuracy from a few lengths of arc, without a jump', () => {
    const lengths = new Set<string>();
    const shares: number[] = [];
    for (let time = 0; time <= 1100; time += 1000 / 60) {
      const nodes = placed(cardFrame(manifest, ONLINE, {}, time, ARC_THEME)).map(
        ({ node }) => node,
      );
      const points = (id: string) => {
        const found = nodes.find((node) => node.id === id);
        return found?.type === 'polygon' ? found.points : null;
      };
      const [start, turned] = [points('grade-ring'), points('grade-ring-end')];
      if (start === null) continue;
      for (const own of [start, turned]) if (own !== null) lengths.add(JSON.stringify(own));
      const angleOf = ([x, y]: readonly number[]) =>
        ((Math.atan2(y!, x!) * 180) / Math.PI - 129.6 + 720) % 360;
      const reach = angleOf(start.slice(-2));
      const turn = nodes.find((node) => node.id === 'grade-ring-turned')?.rotation ?? 0;
      expect(turn, `the two copies meet at ${time} ms`).toBeLessThanOrEqual(reach + 0.5);
      shares.push((reach + turn) / 280.8);
    }
    expect(lengths.size).toBeLessThanOrEqual(8);
    expect(shares).toEqual(shares.toSorted((a, b) => a - b));
    expect(shares.at(-1)).toBeCloseTo(ONLINE.play.accuracy, 2);
    for (const [index, share] of shares.slice(1).entries())
      expect(share - shares[index]!).toBeLessThan(0.07);
  });
});

describe.each(LOOKS)('the names on the vertical cards of %s', (look) => {
  const theme = themeOf(look);
  const wide = 'W'.repeat(15);
  const named = {
    ...ONLINE,
    player: { ...ONLINE.player, name: wide },
    beatmap: { ...ONLINE.beatmap, creator: wide, title: 'W'.repeat(80), artist: 'W'.repeat(80) },
  };

  it.each(['beatmapCard', 'results'])(
    'are made smaller on the %s, never cut, unlike the song',
    (card) => {
      const manifest = pack(`${card}.${look}-vertical`);
      const shown = Object.values(
        texts(cardFrame(manifest, named, {}, 2400, theme, PESSIMISTIC_MEASURER)),
      );
      expect(shown.some((text) => text.endsWith(wide) && !text.includes('…'))).toBe(true);
    },
  );

  it.each(['beatmapCard', 'results'])(
    'and the mods of the %s are those that are not hidden',
    (card) => {
      const manifest = pack(`${card}.${look}-vertical`);
      const chips = (hidden: string[]) =>
        placed(cardFrame(manifest, ONLINE, {}, 2400, theme, undefined, null, hidden)).flatMap(
          ({ node }) => (node.type === 'text' && /^(HD|DT)$/u.test(node.text) ? [node.text] : []),
        );
      expect(chips([])).toEqual(['HD', 'DT']);
      expect(chips(['HD'])).toEqual(['DT']);
    },
  );
});

/** What the room over and under the line of the health bar reaches into; the line itself does not. */
const HEALTH_ROOM_OVER = {
  arc: ['mapInfo', 'playerInfo'],
  block: ['playerInfo'],
  hairline: ['mapInfo', 'playerInfo'],
  arcade: ['mapInfo', 'playerInfo'],
  riso: ['mapInfo', 'playerInfo'],
  visor: ['playerInfo'],
  facet: ['mapInfo', 'playerInfo'],
} as const satisfies Record<(typeof LOOKS)[number], readonly string[]>;

describe.each(LOOKS)('the vertical layout preset of %s', (look) => {
  const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;

  it('is a vertical layout preset, also for the command line, with the vertical styles and cards', () => {
    expect(preset.name).toBe(`${look[0]!.toUpperCase()}${look.slice(1)} Vertical`);
    expect(shapeOfLayoutPreset(preset)).toBe('vertical');
    expect(shapeOfLayoutPreset(builtinAsLayoutPreset(preset))).toBe('vertical');
    const used = [
      ...savedElementClips(preset.parts.tracks).map(({ styleId }) => styleId),
      ...Object.values(preset.parts.scenes).map(([card]) => card!.styleId),
    ];
    const own = OF_ONE_PLAY.filter(({ id }) => id.endsWith(`.${look}-vertical`));
    expect(own).toHaveLength(10 + (MORE[look]?.length ?? 0));
    for (const { id } of own) expect(used).toContain(id);
  });

  it('has no text in the graph of the strain, where it would be too small to read', () => {
    const { styleId, options } = savedElementClips(preset.parts.tracks).find(
      ({ type }) => type === 'strainGraph',
    )!;
    const { manifest } = BUILTIN_PACKS.find((found) => found.manifest.id === styleId)!;
    const nodes = frameIn(manifest, { name: 'strain', params: options }, themeOf(look));
    expect(nodes).not.toEqual([]);
    expect(texts(nodes)).toEqual({});
  });

  it('has every element in the frame, clear of the playfield and of each other', () => {
    const playfield = preset.parts.tracks.video.find(
      (entry) => 'role' in entry && entry.role === 'playfield',
    );
    const playfieldBox =
      playfield !== undefined && 'transform' in playfield ? playfield.transform?.rect : null;
    const boxes = savedElementClips(preset.parts.tracks)
      .filter(({ type }) => type !== 'skip' && type !== 'countdown')
      .map(({ type, styleId, transform }): [string, LayoutRect] => {
        const own = VERTICAL.find(({ id }) => id === styleId);
        const natural = own && { ...own.place, width: own.box.width, height: own.box.height };
        return [type, (transform.rect ?? natural)!];
      });
    expect(boxes).toHaveLength(11);
    const all: [string, LayoutRect][] = [...boxes, ['playfield', playfieldBox!]];
    const crossing: string[] = [];
    for (const [index, [type, box]] of all.entries()) {
      // The bar of Block reaches the sides of the frame, 11 px inside its box.
      const over = look === 'block' && type === 'health' ? 11 : 0;
      const drawn = { ...box, x: box.x + over, width: box.width - 2 * over };
      expect(within(drawn, REFERENCE_FRAMES.vertical), type).toBe(true);
      for (const [other, second] of all.slice(index + 1)) {
        const width =
          Math.min(box.x + box.width, second.x + second.width) - Math.max(box.x, second.x);
        const height =
          Math.min(box.y + box.height, second.y + second.height) - Math.max(box.y, second.y);
        if (width > 0 && height > 0) crossing.push(`${type} ${other}`);
      }
    }
    expect(crossing).toEqual(HEALTH_ROOM_OVER[look].map((type) => `${type} health`));
  });
});
