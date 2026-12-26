/**
 * A pack within every limit of its file may still ask one frame to draw far too much: that frame
 * is not drawn, with the reason, and the pack stays installed.
 */
import { describe, expect, it } from 'vitest';
import { singlePreviewStyle } from '../src/style-folders/preview-styles.ts';
import { styleWarnings } from '../src/style-folders/style-warnings.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { FrameLimitError, evaluateFrame } from '../src/style-packs/run/frame.ts';
import type { GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { MEASURER, frameOf, packWith, programOf } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A row of `texts` texts that each end before a mark of their own, then the next level inside. */
function level(at: number, levels: number, texts: number): Json {
  const row = Array.from({ length: texts }, (_, k) => ({
    type: 'text',
    id: `t${at}x${k}`,
    text: 'ABCDEFGHIJ',
    size: 10,
    shrink: 'both',
    minShrink: 0.1,
    endBefore: { node: `m${at}x${k}`, gap: 0 },
  }));
  const children: Json[] = [
    { type: 'group', layout: { direction: 'row', gap: 0 }, children: row },
    ...row.map((_, k) => ({
      type: 'rect',
      id: `m${at}x${k}`,
      x: 10 * k + 10,
      y: 0,
      width: 1,
      height: 1,
      fill: '#ffffff',
    })),
  ];
  if (at < levels) children.push(level(at + 1, levels, texts));
  return { type: 'group', children };
}

function sound(json: Json): StylePackManifest {
  const result = validateStylePack(
    { ...minimalPack(), formatVersion: 3, id: 'test:score.run', ...json },
    ['style.json'],
  );
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** Whether each of three frames drawn one after the other, as the preview draws them, is drawn. */
function framesDrawn(manifest: StylePackManifest, values: [string, unknown][]): boolean[] {
  const program = programOf(manifest);
  const scope = new FrameScope(program.vars);
  scope.values = new Map(values as [string, Value][]);
  scope.box = { width: manifest.box.width, height: manifest.box.height };
  const inherited = { colour: colourOfHex('#ffffff')!, font: 'body', size: 16, weight: 400 };
  return [1, 2, 3].map(() => {
    scope.beginFrame();
    try {
      evaluateFrame(program, scope, MEASURER, inherited);
      return true;
    } catch (error) {
      if (!(error instanceof FrameLimitError)) throw error;
      return false;
    }
  });
}

describe('a frame that would draw too many nodes', () => {
  it('is not drawn, saying why, though the pack is sound', () => {
    const manifest = sound({ root: [level(1, 3, 40)] });
    expect(() => frameOf(manifest)).toThrow(FrameLimitError);
    expect(() => frameOf(manifest)).toThrow(
      `more than ${STYLE_PACK_LIMITS.frameNodes} nodes in one frame`,
    );
  });

  it('is told by the check of a folder of styles', () => {
    const input = singlePreviewStyle({
      manifest: sound({ root: [level(1, 3, 40)] }),
      needs: [],
      sha256: '0'.repeat(64),
    });
    expect(styleWarnings(input).map(({ message }) => message)).toContainEqual(
      expect.stringContaining(`more than ${STYLE_PACK_LIMITS.frameNodes} nodes in one frame`),
    );
  });

  it('leaves a pack that nests a few texts that end before a node drawn as before', () => {
    expect(frameOf(sound({ root: [level(1, 3, 5)] })).length).toBe(1);
  });
});

describe('a frame that would draw polygons of too many points', () => {
  /** `polygons` polygons, each drawn over the list `strains`. */
  const graphs = (polygons: number) =>
    packWith(
      {
        root: [
          {
            type: 'repeat',
            count: polygons,
            max: polygons,
            item: {
              type: 'polygon',
              each: 'strains',
              pointX: 'item.x * box.width',
              pointY: '50 - item.aim * 20',
              fill: '#ffffff',
            },
          },
        ],
      },
      'strainGraph',
    );
  const strains = Array.from({ length: 4000 }, (_, i) => ({ x: i / 4000, aim: 0.5 }));

  it('is not drawn, saying why, though each polygon counts as one shape of the pack', () => {
    const manifest = graphs(200);
    expect(() => frameOf(manifest, { values: { strains } })).toThrow(FrameLimitError);
    expect(() => frameOf(manifest, { values: { strains } })).toThrow(
      `more than ${STYLE_PACK_LIMITS.framePoints} points in one frame`,
    );
  });

  it('is not drawn when the last point of each polygon has no value, so none is drawn', () => {
    const unfinished = [...strains.slice(0, -1), { x: 1, aim: null }];
    expect(() => frameOf(graphs(200), { values: { strains: unfinished } })).toThrow(
      `more than ${STYLE_PACK_LIMITS.framePoints} points in one frame`,
    );
  });

  it('leaves a few graphs over the longest list of strain sections drawn', () => {
    const longest = Array.from({ length: STYLE_PACK_LIMITS.strainSections }, (_, i) => ({
      x: i / STYLE_PACK_LIMITS.strainSections,
      aim: 0.5,
    }));
    const [drawn] = frameOf(graphs(8), { values: { strains: longest } });
    expect(drawn?.type).toBe('group');
    expect((drawn as GroupFrame).children).toHaveLength(8);
  });
});

describe('whether a frame of many polygons is drawn', () => {
  const strains = Array.from({ length: 4000 }, (_, i) => ({ x: i / 4000, aim: 0.5 }));
  /** `polygons` polygons over `strains`, each with `extra`, after the nodes `first`. */
  const graphs = (polygons: number, extra: Json, first: Json[] = []) =>
    packWith(
      {
        formatVersion: 5,
        root: [
          ...first,
          ...Array.from({ length: polygons }, () => ({
            type: 'polygon',
            each: 'strains',
            pointX: 'item.x * box.width',
            pointY: '50 - item.aim * 20',
            fill: '#ffffff',
            ...extra,
          })),
        ],
      },
      'strainGraph',
    );
  const threeFrames = (
    manifest: StylePackManifest,
    values: [string, unknown][] = [['strains', strains]],
  ): boolean[] => framesDrawn(manifest, values);

  it('does not depend on the frames drawn before it, for stepped lines of 120,000 items', () => {
    expect(threeFrames(graphs(30, { stepped: true }))).toEqual([true, true, true]);
  });

  it('counts nothing more for a point that calls functions of numbers', () => {
    const numeric = { pointY: 'max(0, 50 - item.aim * 20) + min(1, item.aim)' };
    expect(threeFrames(graphs(20, numeric))).toEqual([true, true, true]);
  });

  describe('a point that reads a text', () => {
    const mods = Array.from({ length: 3232 }, () => ({ acronym: 'HD' }));
    const rows: [string, unknown][] = [['leaderboard.rowMods', mods]];
    const hundred = `'${'a'.repeat(100)}'`;
    /** 30 polygons over the 3,232 mods, each point reading the length of `--t`. */
    const lengths = (t: string) =>
      packWith(
        {
          formatVersion: 5,
          vars: { u: hundred, t },
          root: Array.from({ length: 30 }, () => ({
            type: 'polygon',
            each: 'leaderboard.rowMods',
            pointX: 'index',
            pointY: 'length(var(--t))',
            fill: '#ffffff',
          })),
        },
        'leaderboard',
      );

    it('counts one more for every 50 characters of its length, so a long one stops the frame', () => {
      const long = Array.from({ length: 20 }, () => 'var(--u)').join(' + ');
      expect(threeFrames(lengths(long), rows)).toEqual([false, false, false]);
      expect(threeFrames(lengths('slice(var(--u), 0, 50)'), rows)).toEqual([true, true, true]);
      expect(threeFrames(lengths('var(--u)'), rows)).toEqual([false, false, false]);
    });

    it.each([
      ['countUp', 'length(countUp(var(--t), 0.5))'],
      ['initials', 'length(initials(var(--t), 3))'],
      ['slice', 'length(slice(var(--t), 1, 1999))'],
    ])('counts more for each character %s reads, so a long text stops the frame', (_, pointY) => {
      /** One polygon over the 3,232 mods, `--t` being `--u` joined `times` times. */
      const one = (times: number) =>
        packWith(
          {
            formatVersion: 5,
            vars: {
              u: `'${'1 '.repeat(50)}'`,
              t: Array.from({ length: times }, () => 'var(--u)').join(' + '),
            },
            root: [{ type: 'polygon', each: 'leaderboard.rowMods', pointX: 'index', pointY }],
          },
          'leaderboard',
        );
      expect(threeFrames(one(20), rows)).toEqual([false, false, false]);
      expect(threeFrames(one(1), rows)).toEqual([true, true, true]);
    });

    it('counts next to nothing for short texts it compares', () => {
      const pack = packWith(
        {
          formatVersion: 5,
          vars: { side: "'mid'" },
          root: Array.from({ length: 40 }, () => ({
            type: 'polygon',
            each: 'leaderboard.rowMods',
            pointX: 'index',
            pointY: "var(--side) == 'left' ? 1 : 0",
          })),
        },
        'leaderboard',
      );
      expect(threeFrames(pack, rows)).toEqual([true, true, true]);
    });

    it('counts one more for every 1,600 characters of two texts it compares', () => {
      const compares = Array.from({ length: 6 }, () => '(var(--t) == var(--s) ? 1 : 0)')
        .concat(Array.from({ length: 6 }, () => '(var(--t) != var(--s) ? 1 : 0)'))
        .join(' + ');
      /** Two polygons over the 3,232 mods comparing `--t` and `--s`, each `--u` `times` times. */
      const two = (times: number) => {
        const joined = Array.from({ length: times }, () => 'var(--u)').join(' + ');
        return packWith(
          {
            formatVersion: 5,
            vars: { u: hundred, t: joined, s: `${joined} + ''` },
            root: Array.from({ length: 2 }, () => ({
              type: 'polygon',
              each: 'leaderboard.rowMods',
              pointX: 'index',
              pointY: compares,
            })),
          },
          'leaderboard',
        );
      };
      expect(threeFrames(two(20), rows)).toEqual([false, false, false]);
      expect(threeFrames(two(1), rows)).toEqual([true, true, true]);
    });

    it('counts one more for every 100 characters in a point a polygon lists itself', () => {
      const corners = Array.from({ length: 64 }, (_, k) => [k, 'length(var(--t))']);
      const listed = (t: string) =>
        packWith(
          {
            formatVersion: 5,
            vars: { u: hundred, t },
            root: [
              { type: 'repeat', count: 200, max: 200, item: { type: 'polygon', points: corners } },
            ],
          },
          'leaderboard',
        );
      const long = Array.from({ length: 20 }, () => 'var(--u)').join(' + ');
      expect(threeFrames(listed(long), rows)).toEqual([false, false, false]);
      expect(threeFrames(listed('var(--u)'), rows)).toEqual([true, true, true]);
    });
  });

  it('counts the points a polygon lists itself', () => {
    const corners = Array.from({ length: 64 }, (_, k) => [k, k % 2]);
    const listed = [
      { type: 'repeat', count: 200, max: 200, item: { type: 'polygon', points: corners } },
    ];
    // 12,800 listed points and 188,000 items.
    expect(threeFrames(graphs(47, {}, listed))).toEqual([false, false, false]);
    expect(threeFrames(graphs(46, {}, listed))).toEqual([true, true, true]);
  });

  it('counts what the end of a cut line reads', () => {
    const counted = Array.from({ length: 10 }, () => 'length(countUp(var(--t), 0.5))').join(' + ');
    /** 200 lines of two points, cut where `counted` says; `--t` is `times` × 100 characters. */
    const cut = (times: number) =>
      packWith(
        {
          formatVersion: 5,
          vars: {
            u: `'${'1 '.repeat(50)}'`,
            t: Array.from({ length: times }, () => 'var(--u)').join(' + '),
          },
          root: [
            {
              type: 'repeat',
              count: 200,
              max: 200,
              item: {
                type: 'polygon',
                each: 'strains',
                pointX: 'item.x * box.width',
                pointY: '50 - item.aim * 20',
                untilX: `${counted} + box.width`,
                close: 'none',
                stroke: { width: 1, colour: '#ffffff' },
              },
            },
          ],
        },
        'strainGraph',
      );
    const two: [string, unknown][] = [['strains', strains.slice(0, 2)]];
    expect(threeFrames(cut(20), two)).toEqual([false, false, false]);
    expect(threeFrames(cut(1), two)).toEqual([true, true, true]);
  });

  it('does not depend on the frames drawn before it, for 240,000 items cut in half', () => {
    expect(threeFrames(graphs(60, { untilX: 'box.width / 2' }))).toEqual([false, false, false]);
  });
});

describe('a frame whose properties and variables read too much', () => {
  const mods = Array.from({ length: 3232 }, () => ({ acronym: 'HD' }));
  const values: [string, unknown][] = [['leaderboard.rowMods', mods]];
  const counted = 'length(countUp(var(--t), 0.5))';
  /** `--t` is `--u` (100 characters) joined `times` times. */
  const texts = (times: number) => ({
    u: `'${'1 '.repeat(50)}'`,
    t: Array.from({ length: times }, () => 'var(--u)').join(' + '),
  });
  const rects = (count: number, props: Json) =>
    Array.from({ length: count }, () => ({
      type: 'rect',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      fill: '#ffffff',
      ...props,
    }));
  const board = (json: Json) => packWith({ formatVersion: 5, ...json }, 'leaderboard');
  const threeFrames = (manifest: StylePackManifest): boolean[] => framesDrawn(manifest, values);

  it('is not drawn when its properties read long texts, saying why', () => {
    const props = { x: counted, y: counted, width: counted, height: counted };
    const manifest = board({ vars: texts(20), root: rects(200, props) });
    expect(() => frameOf(manifest, { values: Object.fromEntries(values) as never })).toThrow(
      `more than ${STYLE_PACK_LIMITS.frameWork} units`,
    );
    expect(threeFrames(manifest)).toEqual([false, false, false]);
    expect(threeFrames(board({ vars: texts(1), root: rects(200, props) }))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('is not drawn when its variables read long texts', () => {
    const thirteen = Array.from({ length: 13 }, () => counted).join(' + ');
    const heavy = (times: number) => {
      const vars: Json = texts(times);
      for (let k = 0; k < 40; k++) vars[`v${k}`] = thirteen;
      return board({
        vars,
        root: rects(40, {}).map((rect, k) => ({ ...rect, x: `var(--v${k})` })),
      });
    };
    expect(threeFrames(heavy(20))).toEqual([false, false, false]);
    expect(threeFrames(heavy(1))).toEqual([true, true, true]);
  });

  it('counts only the items a slice of a list gives, so every row may slice the mods', () => {
    const rows = Array.from({ length: 101 }, (_, k) => ({ modStart: 32 * k, modEnd: 32 * k + 32 }));
    const slice = {
      type: 'repeat',
      each: 'slice(leaderboard.rowMods, item.modStart, item.modEnd)',
      max: 4,
      item: rects(1, {})[0],
    };
    const manifest = board({
      root: [
        {
          type: 'repeat',
          each: 'leaderboard.rows',
          max: 101,
          item: { type: 'group', children: [slice, slice, slice] },
        },
      ],
    });
    const drawn = frameOf(manifest, {
      values: { 'leaderboard.rows': rows, 'leaderboard.rowMods': mods } as never,
    });
    expect((drawn[0] as GroupFrame).children).toHaveLength(101);
  });

  it('leaves what the points of a polygon read to the limit of points, in every frame', () => {
    // The points read 132,512 and the rectangles 106,050: each within its own limit.
    const manifest = board({
      vars: texts(20),
      root: [
        {
          type: 'polygon',
          each: 'leaderboard.rowMods',
          pointX: 'index',
          pointY: 'length(var(--t))',
          fill: '#ffffff',
        },
        ...rects(150, { x: counted }),
      ],
    });
    expect(threeFrames(manifest)).toEqual([true, true, true]);
  });

  it('counts what the variables a polygon reads read towards the frame, not the points', () => {
    const thirteen = Array.from({ length: 13 }, () => counted).join(' + ');
    const vars: Json = texts(20);
    for (let k = 0; k < 16; k++) vars[`v${k}`] = thirteen;
    const sum = Array.from({ length: 16 }, (_, k) => `var(--v${k})`).join(' + ');
    // The variables read 147,265 units and the 19 polygons have 61,408 points.
    const polygon = { type: 'polygon', each: 'leaderboard.rowMods', pointX: 'index', pointY: sum };
    const manifest = board({ vars, root: Array.from({ length: 19 }, () => polygon) });
    expect(threeFrames(manifest)).toEqual([true, true, true]);
  });
});

describe('a frame of a style that finds rows and compares texts', () => {
  const rows = Array.from({ length: 101 }, (_, k) => ({ name: `Row ${k}`, live: k === 60 }));
  const found = "indexOf(leaderboard.rows, 'live')";
  const board = (json: Json) => packWith({ formatVersion: 5, ...json }, 'leaderboard');
  const threeFrames = (manifest: StylePackManifest, values: [string, unknown][]) =>
    framesDrawn(manifest, values);

  it.each([
    ['five texts of four properties', 'text', 5, ['x', 'y', 'size', 'opacity']],
    ['four shapes of five properties', 'rect', 4, ['x', 'y', 'width', 'height', 'opacity']],
  ])('draws 101 rows that each find the live row 20 times, in %s', (_, type, count, names) => {
    const props = Object.fromEntries(names.map((name) => [name, `1 + ${found} * 0`]));
    const node = (k: number) =>
      type === 'text'
        ? { type, id: `n${k}`, text: 'Name', ...props }
        : { type, id: `n${k}`, fill: '#ffffff', ...props };
    const manifest = board({
      root: [
        {
          type: 'repeat',
          each: 'leaderboard.rows',
          max: 101,
          item: { type: 'group', children: Array.from({ length: count }, (_, k) => node(k)) },
        },
      ],
    });
    expect(threeFrames(manifest, [['leaderboard.rows', rows]])).toEqual([true, true, true]);
  });

  it('draws 200 items that each compare texts of 2,000 characters 90 times', () => {
    const ten = Array.from({ length: 10 }, () => '(var(--t) == var(--s) ? 1 : 0)').join(' + ');
    const joined = Array.from({ length: 20 }, () => 'var(--u)').join(' + ');
    const rect = { type: 'rect', x: ten, y: ten, width: ten, height: 1, fill: '#ffffff' };
    const manifest = board({
      vars: { u: `'${'1 '.repeat(50)}'`, t: joined, s: `${joined} + ''` },
      root: [
        {
          type: 'repeat',
          count: 200,
          max: 200,
          item: { type: 'group', children: [rect, rect, rect] },
        },
      ],
    });
    expect(threeFrames(manifest, [])).toEqual([true, true, true]);
  });
});

describe('a frame of a style that looks through a list too often', () => {
  const board = (json: Json) => packWith({ formatVersion: 5, ...json }, 'leaderboard');
  const rect = { type: 'rect', fill: '#ffffff' };

  it('is not drawn when 101 rows find the live row too often', () => {
    const rows = Array.from({ length: 101 }, (_, k) => ({ name: `Row ${k}`, live: k === 60 }));
    const names = ['x', 'y', 'width', 'height', 'opacity'];
    // Each indexOf() over 101 rows counts 7: 5,050 properties of `terms` calls each.
    const finding = (terms: number) => {
      const sum = Array.from({ length: terms }, () => "indexOf(leaderboard.rows, 'live')");
      const props = Object.fromEntries(names.map((name) => [name, `1 + (${sum.join(' + ')}) * 0`]));
      const rects = Array.from({ length: 10 }, (_, k) => ({ ...rect, id: `r${k}`, ...props }));
      return board({
        root: [
          {
            type: 'repeat',
            each: 'leaderboard.rows',
            max: 101,
            item: { type: 'group', children: rects },
          },
        ],
      });
    };
    const values: [string, unknown][] = [['leaderboard.rows', rows]];
    expect(framesDrawn(finding(6), values)).toEqual([false, false, false]);
    expect(framesDrawn(finding(4), values)).toEqual([true, true, true]);
  });

  /** `times` repeats of the first `count` of `length` rows, the last of them the live one. */
  const taking = (length: number, count: number, times: number): boolean[] => {
    const rows = Array.from({ length }, (_, k) => ({ name: 'Row', live: k === length - 1 }));
    const taken = {
      type: 'repeat',
      each: `take(leaderboard.rows, ${count}, 'live')`,
      max: 1,
      item: rect,
    };
    const manifest = board({ root: [{ type: 'repeat', count: times, max: 200, item: taken }] });
    return framesDrawn(manifest, [['leaderboard.rows', rows]]);
  };

  it('counts what take() with a field looks through past the items it gives', () => {
    // One item given and 16,000 more looked through: about 1,000 each.
    expect(taking(16_001, 1, 200)).toEqual([false, false, false]);
    expect(taking(16_001, 1, 100)).toEqual([true, true, true]);
  });

  it('counts only the items take() with a field gives when the list has no more', () => {
    expect(taking(16_000, 16_000, 12)).toEqual([true, true, true]);
    expect(taking(16_000, 20_000, 12)).toEqual([true, true, true]);
    expect(taking(16_000, 16_000, 13)).toEqual([false, false, false]);
  });
});
