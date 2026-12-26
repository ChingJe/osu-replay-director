/**
 * The mods of a leaderboard row on lines under each other, in each look: which words are on which
 * line, that none is cut or runs over another, and the same for the icons of a skin.
 */
import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../src/theme/theme.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { corners, compose, IDENTITY, own } from '../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../test-support/frame-affine.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import type { CompiledNode, PropEvaluator } from '../src/style-packs/run/program.ts';
import { checkedPacks, frameIn, stateInputs } from './set-pack-states.ts';
import type { CheckedPack } from './set-pack-states.ts';
import { programOf } from './style-pack-run-fixtures.ts';

const PACKS = checkedPacks().filter(
  ({ manifest }) =>
    lookOfPack(manifest.id) !== null &&
    manifest.orientation === undefined &&
    manifest.id.startsWith('builtin:leaderboard.'),
);
const MODS = 'HDDTHRFLNFSOSDTDMRCN'.match(/../g)!;

interface Play {
  readonly mods: readonly string[];
  readonly speed?: number;
  readonly icons?: boolean;
  readonly live?: boolean;
  readonly rows?: number;
}

/** The first row of a board whose first row is `play`; the rest have no mods. */
function rowOf({ manifest, theme }: CheckedPack, play: Play): FrameNode {
  const sample = stateInputs(manifest, { name: 'normal' }).values['leaderboard.rows'] as Item[];
  const list = play.mods.map((acronym) =>
    play.icons === true
      ? { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': 1.3 }
      : { acronym },
  );
  const rows = sample.map((row, at) => ({
    ...row,
    pp: 1286.4,
    mods: at === 0 ? play.mods.join('') : '',
    speed: at === 0 ? (play.speed ?? null) : null,
    modStart: at === 0 ? 0 : list.length,
    modEnd: list.length,
    hasModIcons: at === 0 && play.icons === true,
    live: play.live === true ? at === 0 : row.live!,
  }));
  const frame = frameIn(
    manifest,
    {
      name: 'mod-lines',
      values: { 'leaderboard.rows': rows, 'leaderboard.rowMods': list, pp: 1286.4 },
      ...(play.rows === undefined ? {} : { params: { rows: play.rows } }),
      measurer: fontMeasurer(theme.fonts),
    },
    theme,
  );
  return nodesOf(frame).find(({ node }) => node.id === 'row')!.node;
}

/** `pack` drawn by a program that counts the properties it works out inside the lines of mods. */
function countingLines(pack: CheckedPack): { pack: CheckedPack; worked: () => number } {
  const manifest = { ...pack.manifest };
  let worked = 0;
  const walk = (node: CompiledNode, inside: boolean): void => {
    if (inside) {
      const props = node.props as Map<string, PropEvaluator>;
      for (const [name, evaluate] of [...props]) {
        props.set(name, (scope) => {
          worked++;
          return evaluate(scope);
        });
      }
    }
    const lines = inside || node.id === 'mod-lines' || node.id === 'mod-icon-lines';
    for (const child of node.children) walk(child, lines);
    if (node.repeat !== null) walk(node.repeat.item, lines);
  };
  for (const node of programOf(manifest).root) walk(node, false);
  return { pack: { ...pack, manifest }, worked: () => worked };
}

const pointsOf = (flat: readonly number[]): [number, number][] =>
  flat.flatMap((x, at) => (at % 2 === 0 ? [[x, flat[at + 1]!] as [number, number]] : []));

interface Drawn {
  readonly node: FrameNode;
  readonly at: Map2;
}

function nodesOf(nodes: readonly FrameNode[], map: Map2 = IDENTITY): Drawn[] {
  return nodes.flatMap((node) => {
    const at = compose(map, own(node));
    return [{ node, at }, ...(node.type === 'group' ? nodesOf(node.children, at) : [])];
  });
}

/** The words of the lines, top to bottom, with the box of their capitals in the row's pixels. */
function wordsOf(row: FrameNode) {
  return nodesOf([row]).flatMap(({ node, at }) => {
    if (node.type !== 'text' || !/^mod-(line|icons)-.*-text$|^mod-icons-speed/.test(node.id ?? ''))
      return [];
    // The capitals are centred on the middle of the text's place (`textEdge: 'cap'`).
    const half = 0.36 * node.size;
    const [x0, y0, x1, y1] = corners(at, [
      [0, -half],
      [node.textWidth, half],
    ]);
    return [{ text: node.text, size: node.size * at.d, shrink: node.shrink, x0, y0, x1, y1 }];
  });
}

const textsOf = (row: FrameNode): string[] => wordsOf(row).map(({ text }) => text);

describe.each(PACKS.map((pack) => [pack.manifest.id, pack] as const))('%s', (id, pack) => {
  const narrow = id.includes('arcade');
  const count = (n: number, more: Partial<Play> = {}) =>
    rowOf(pack, { mods: MODS.slice(0, n), ...more });

  it('keeps up to three mods on their one line', () => {
    for (const icons of [false, true]) {
      for (const n of [0, 1, 2, 3]) {
        const ids = nodesOf([count(n, { icons })]).map(({ node }) => node.id);
        expect(ids).not.toContain('mod-lines');
        expect(ids).not.toContain('mod-icon-lines');
      }
    }
  });

  it('writes two mods on a line, and what is left on the last', () => {
    expect(textsOf(count(4))).toEqual(['HDDT', 'HRFL']);
    if (narrow) {
      expect(textsOf(count(5))).toEqual(['HDDTHR', 'FLNF']);
      expect(textsOf(count(8))).toEqual(['HDDTHRFL', 'NFSOSDTD']);
      expect(textsOf(count(9))).toEqual(['HDDTHRFLNF', 'SOSDTDMR']);
      return;
    }
    expect(textsOf(count(5))).toEqual(['HDDT', 'HRFL', 'NF']);
    expect(textsOf(count(8))).toEqual(['HDDT', 'HRFL', 'NFSO', 'SDTD']);
    expect(textsOf(count(9))).toEqual(['HDDT', 'HRFL', 'NFSO', 'SDTDMR']);
    expect(textsOf(rowOf(pack, { mods: ['HD', 'DT', 'HR', 'FL', 'SV2'] }))).toEqual([
      'HDDT',
      'HRFL',
      'SV2',
    ]);
  });

  it('writes a speed of the row’s own on the line under its mods', () => {
    expect(textsOf(rowOf(pack, { mods: ['DT'], speed: 1.15 }))).toEqual(['DT', '1.15×']);
    expect(textsOf(count(3, { speed: 1.15, live: true }))).toEqual(['HDDTHR', '1.15×']);
    expect(textsOf(count(5, { speed: 0.6 }))).toEqual(
      narrow ? ['HDDTHRFLNF', '0.60×'] : ['HDDT', 'HRFL', 'NF', '0.60×'],
    );
    expect(textsOf(count(8, { speed: 0.6 })).at(-1)).toBe('0.60×');
    expect(textsOf(count(3, { speed: 1.15, icons: true }))).toEqual(['1.15×']);
  });

  it('keeps the words whole, apart, inside the row and, up to eight mods, 11.33 px high', () => {
    for (const speed of [undefined, 1.15]) {
      for (let n = speed === undefined ? 4 : 1; n <= 10; n++) {
        const row = count(n, speed === undefined ? {} : { speed });
        const words = wordsOf(row);
        const what = `${n} mods, speed ${speed}`;
        expect(words.map(({ text }) => text).join('')).toBe(
          MODS.slice(0, n).join('') + (speed === undefined ? '' : '1.15×'),
        );
        for (const [at, word] of words.entries()) {
          expect(word.shrink, what).toBeGreaterThanOrEqual(0.56);
          expect(word.x1, what).toBeLessThanOrEqual(row.width + 0.5);
          expect(word.y0, what).toBeGreaterThanOrEqual(1);
          expect(word.y1, what).toBeLessThanOrEqual(row.height - 1);
          if (at > 0) expect(word.y0, what).toBeGreaterThanOrEqual(words[at - 1]!.y1);
          if (n <= 8 && speed === undefined) {
            expect(word.size, what).toBeGreaterThanOrEqual(narrow ? 10.7 : 11.32);
          }
        }
      }
    }
  });

  it('keeps the plate, the words and the icons clear of the pp above them, commas and all', () => {
    const own = pack.theme.fonts;
    for (const fonts of [
      own,
      ...FONT_IDS.map((font) => ({ display: font, body: font, numbers: font })),
    ]) {
      const theme = { ...pack.theme, fonts: { ...own, ...fonts } };
      for (const rows of [8, 12]) {
        for (const live of [false, true]) {
          for (const icons of [false, true]) {
            for (const [n, speed] of [
              [4, undefined],
              [8, undefined],
              [1, 1.15],
              [8, 1.15],
            ] as const) {
              const row = rowOf(
                { manifest: pack.manifest, theme },
                {
                  mods: MODS.slice(0, n),
                  rows,
                  live,
                  icons,
                  ...(speed === undefined ? {} : { speed }),
                },
              );
              const what = `${theme.fonts.numbers}, rows ${rows}, live ${live}, icons ${icons}, ${n} mods, speed ${speed}`;
              const { texts } = checkTextBoxes([row], row, fontMeasurer(theme.fonts), theme.fonts);
              const pp = texts.find(({ id: of }) => of === 'pp')!;
              expect(pp.text, what).toContain('1,286');
              const scale = nodesOf([row]).find(({ node }) => node.id === 'pp')!.at.d;
              const drawn = nodesOf([row]).filter(({ node }) =>
                /^mod-(lines-plate$|icon-(\d|last))/.test(node.id ?? ''),
              );
              const boxes = [
                ...drawn.map(({ node, at }) =>
                  corners(
                    at,
                    node.type === 'polygon'
                      ? pointsOf(node.points)
                      : [
                          [0, 0],
                          [node.width, node.height],
                        ],
                  ),
                ),
                ...wordsOf(row).map(({ x0, y0, x1, y1 }) => [x0, y0, x1, y1] as const),
              ];
              expect(boxes.length, what).toBeGreaterThan(0);
              const plated = nodesOf([row]).some(({ node }) => node.id === 'mod-lines-plate');
              if (narrow && !icons) expect(plated, what).toBe(true);
              for (const [x0, y0, x1, y1] of boxes) {
                // The columns of the other looks stand beside the pp.
                const beside = x0 >= pp.x1 - 0.5 || x1 <= pp.x0 + 0.5;
                if (!beside) expect((y0 - pp.commas!) / scale, what).toBeGreaterThanOrEqual(1);
                expect(y1, what).toBeLessThanOrEqual(row.height);
              }
            }
          }
        }
      }
    }
  });

  it('keeps one line of mods, its plate and its icons clear of the commas of the pp', () => {
    const own = pack.theme.fonts;
    for (const fonts of [
      own,
      ...FONT_IDS.map((font) => ({ display: font, body: font, numbers: font })),
    ]) {
      const theme = { ...pack.theme, fonts: { ...own, ...fonts } };
      for (const rows of [8, 12]) {
        for (const live of [false, true]) {
          for (const icons of [false, true]) {
            for (const n of [1, 2, 3]) {
              const row = rowOf(
                { manifest: pack.manifest, theme },
                { mods: MODS.slice(0, n), rows, live, icons },
              );
              const what = `${theme.fonts.numbers}, rows ${rows}, live ${live}, icons ${icons}, ${n} mods`;
              const { texts } = checkTextBoxes([row], row, fontMeasurer(theme.fonts), theme.fonts);
              const pp = texts.find(({ id: of }) => of === 'pp')!;
              expect(pp.text, what).toContain('1,286');
              const scale = nodesOf([row]).find(({ node }) => node.id === 'pp')!.at.d;
              const drawn = nodesOf([row]).filter(({ node }) =>
                /^(mods-plate|mod-icon|mod-badge-plate)$/.test(node.id ?? ''),
              );
              if (narrow) expect(drawn.length, what).toBeGreaterThan(0);
              for (const { node, at } of drawn) {
                const [x0, y0, x1] = corners(
                  at,
                  node.type === 'polygon'
                    ? pointsOf(node.points)
                    : [
                        [0, 0],
                        [node.width, node.height],
                      ],
                );
                const beside = x0 >= pp.x1 - 0.5 || x1 <= pp.x0 + 0.5;
                if (!beside) expect((y0 - pp.commas!) / scale, what).toBeGreaterThanOrEqual(1);
              }
            }
          }
        }
      }
    }
  });

  it('lays the icons out in the same lines, none over another', () => {
    for (const [n, speed] of [
      [4, undefined],
      [8, undefined],
      [9, undefined],
      [5, 1.15],
      [3, 1.15],
    ] as const) {
      const row = count(n, { icons: true, ...(speed === undefined ? {} : { speed }) });
      const boxes = nodesOf([row])
        .filter(({ node }) => /^mod-icon-/.test(node.id ?? '') && node.type === 'image')
        .map(({ node, at }) =>
          corners(at, [
            [0, 0],
            [node.width, node.height],
          ]),
        );
      expect(boxes).toHaveLength(n);
      const column = nodesOf([row]).find(({ node }) => node.id === 'mod-icon-lines')!;
      const [left] = corners(column.at, [[0, 0]]);
      for (const [at, [x0, y0, x1, y1]] of boxes.entries()) {
        expect(x0).toBeGreaterThanOrEqual(left - 0.01);
        expect(x1).toBeLessThanOrEqual(left + column.node.width * column.at.a + 0.01);
        expect(y0).toBeGreaterThanOrEqual(1);
        expect(y1).toBeLessThanOrEqual(row.height - 1);
        for (const other of boxes.slice(at + 1)) {
          const over =
            Math.min(x1, other[2]) - Math.max(x0, other[0]) > 0.01 &&
            Math.min(y1, other[3]) - Math.max(y0, other[1]) > 0.01;
          expect(over, `${n} icons`).toBe(false);
        }
      }
    }
  });

  it('works out nothing of the lines for a row that has its mods on one', () => {
    for (const icons of [false, true]) {
      const { pack: counted, worked } = countingLines(pack);
      for (const n of [0, 1, 2, 3]) rowOf(counted, { mods: MODS.slice(0, n), icons });
      expect(worked()).toBe(0);
      rowOf(counted, { mods: MODS.slice(0, 4), icons });
      expect(worked()).toBeGreaterThan(0);
    }
  });
});
