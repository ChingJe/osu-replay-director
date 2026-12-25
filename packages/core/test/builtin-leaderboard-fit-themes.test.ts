/**
 * The names and values of the three standalone Showcase leaderboards in every built-in theme and
 * in each shipped font (one font for every role), with the real width of every letter:
 * a row that fits without any limit (what the styles drew before they had one) is drawn exactly
 * the same, and a name of the widest letters beside a ten-digit score runs into nothing.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { ALIGN_SHARE } from '../src/style-packs/run/text-lines.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { BUILTIN_THEMES, FONT_IDS } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const STYLES = ['avatar', 'card', 'compact'] as const;

/** Every built-in theme, and the Showcase's with each shipped font for every role. */
const THEMES: [string, ComponentTheme][] = [
  ...Object.entries(BUILTIN_THEMES),
  ...FONT_IDS.map((font): [string, ComponentTheme] => [
    font,
    { ...BUILTIN_THEMES.director, fonts: { display: font, body: font, numbers: font } },
  ]),
];

const manifestOf = (style: string): StylePackManifest =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === `builtin:leaderboard.${style}`)!.manifest;

/**
 * `node` without what limits the width of its names, values and second lines: the style as it was
 * drawn before they had a limit.
 */
function unlimited(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(unlimited);
  if (typeof node !== 'object' || node === null) return node;
  const record = node as Record<string, unknown>;
  const limited = typeof record.id === 'string' && /^(name|value|stats|detail)$/.test(record.id);
  return Object.fromEntries(
    Object.entries(record)
      .filter(
        ([key]) => !(limited && ['maxWidth', 'shrink', 'minShrink', 'endBefore'].includes(key)),
      )
      .map(([key, value]) => [key, unlimited(value)]),
  );
}

const bareForms = new Map<string, StylePackManifest>();

/** The unlimited form of `style`, one object for each, so that it is compiled once. */
function bareOf(style: string): StylePackManifest {
  let bare = bareForms.get(style);
  if (bare === undefined) {
    bare = unlimited(manifestOf(style)) as StylePackManifest;
    bareForms.set(style, bare);
  }
  return bare;
}

function row(
  rank: number,
  name: string,
  score: number,
  pp: number,
  grade: string,
  accuracy: string,
  live: boolean,
): Item {
  return {
    rank,
    'rank.text': String(rank),
    name,
    avatar: null,
    pp,
    score,
    'score.total': score,
    accuracy: 0.9842,
    'combo.max': 1234,
    'count.miss': 0,
    mods: 'HDDT',
    grade,
    'grade.colour': colourOfHex('#f2c94c')!,
    'accuracy.text': accuracy,
    live,
  };
}

interface Case {
  readonly frame: FrameNode[];
  readonly bare: FrameNode[];
  readonly manifest: StylePackManifest;
  readonly theme: ComponentTheme;
}

/** The frame of `style` and of its unlimited form, with `name` on the first and last rows. */
function draw(
  style: string,
  theme: ComponentTheme,
  options: { order: 'pp' | 'score'; mode: string; stagger: number; cards?: number },
  data: { name: string; score: number; pp: number; grade: string; accuracy: string },
): Case {
  const manifest = manifestOf(style);
  const cards = options.cards ?? 6;
  const rows = Array.from({ length: cards }, (_, index) => index + 1).map((rank) =>
    row(
      rank,
      rank === 1 || rank === cards ? data.name : `Player ${rank}`,
      data.score,
      data.pp,
      data.grade,
      data.accuracy,
      rank === 1,
    ),
  );
  const params: Record<string, Value> = {
    rows: cards,
    order: options.order,
    highlight: colourOfHex('#8e9aff')!,
    avatar: true,
    stats: true,
    footer: true,
    stagger: options.stagger,
    fill: colourOfHex('#232328')!,
    listMode: options.mode,
    anchor: 'bottom',
    scrollTime: 300,
  };
  const input = {
    values: { 'leaderboard.rows': rows, 'leaderboard.order': options.order },
    params,
    theme: themeValues(theme),
    measurer: fontMeasurer(theme.fonts),
  };
  return {
    frame: frameOf(manifest, input),
    bare: frameOf(bareOf(style), input),
    manifest,
    theme,
  };
}

/** What the check finds beside the least size: the rows' texts overlapping or leaving the plate. */
const problems = (found: Case, frame: FrameNode[]): string[] =>
  checkTextBoxes(frame, found.manifest.box, fontMeasurer(found.theme.fonts), found.theme.fonts)
    .violations.filter(
      (one) =>
        one.rule !== 'squashed' &&
        /^(name|grade|value|stats|accuracy|detail)(-follow)?$/.test(one.a),
    )
    .map((one) => `${one.rule} ${one.a} ${one.b ?? ''} ${one.detail}`);

/** A text of a row with where it stands in the pixels of the board. */
interface Placed {
  readonly left: number;
  readonly right: number;
  readonly shrink: number;
}

/** The texts of `frame` named `names` (with or without `-follow`), by name, in the pixels of its first node. */
function placed(nodes: readonly FrameNode[], x: number, found: Map<string, Placed>): void {
  for (const node of nodes) {
    if (node.type === 'text' && node.id !== null) {
      const name = node.id.replace(/-follow$/, '');
      if (!found.has(name)) {
        const left = x + node.x - node.textWidth * ALIGN_SHARE[node.align];
        found.set(name, { left, right: left + node.textWidth, shrink: node.shrink });
      }
    } else if (node.type === 'group') placed(node.children, x + node.x, found);
  }
}

/** The groups of `nodes` that are one row (they hold a name and a value and no smaller group does). */
function rowsOf(nodes: readonly FrameNode[]): GroupFrame[] {
  const rows: GroupFrame[] = [];
  const holds = (node: FrameNode): boolean => {
    const names = new Map<string, Placed>();
    placed([node], -node.x, names);
    return names.has('name') && names.has('value');
  };
  const visit = (node: FrameNode): void => {
    if (node.type !== 'group' || !holds(node)) return;
    const inner = node.children.filter(holds);
    if (inner.length === 0) rows.push(node);
    else for (const child of inner) visit(child);
  };
  for (const node of nodes) visit(node);
  return rows;
}

/** What a row leaves between its texts: the grade (or the name) and the value, the second line and the accuracy. */
function clearances(row: GroupFrame): { what: string; clear: number; text: Placed }[] {
  const found = new Map<string, Placed>();
  placed([row], -row.x, found);
  const name = found.get('name')!;
  const value = found.get('value')!;
  const last = found.get('grade') ?? name;
  const out = [
    { what: 'name-value', clear: value.left - Math.max(last.right, name.right), text: name },
  ];
  for (const [first, second] of [
    ['stats', 'accuracy'],
    ['detail', 'value'],
  ] as const) {
    const one = found.get(first);
    const other = found.get(second);
    if (one !== undefined && other !== undefined) {
      out.push({ what: `${first}-${second}`, clear: other.left - one.right, text: one });
    }
  }
  return out;
}

/** The gap the rows keep between their texts. */
const GAP = 8;

describe('the Showcase leaderboards in every theme and font', () => {
  it('draw a row that had its gaps as it was drawn without a limit, and keep the gap otherwise', () => {
    const names = [
      'Ana',
      'Marlowe',
      'Quillon',
      'Grayfox',
      'Brightwell',
      'xxSkyWalkerxx',
      'Hello World Nam',
      'Sixteen Chars Nm',
    ];
    let compared = 0;
    const differing: string[] = [];
    const tight: string[] = [];
    for (const style of STYLES) {
      for (const [id, theme] of THEMES) {
        for (const order of ['pp', 'score'] as const) {
          for (const [score, pp] of [
            [1_234_567, 123.4],
            [12_345_678, 1234.5],
            [987_654_321, 12_345.6],
          ] as const) {
            for (const mode of ['top', 'follow']) {
              for (const stagger of [0, 18, 40]) {
                for (const name of names) {
                  const found = draw(
                    style,
                    theme,
                    { order, mode, stagger },
                    { name, score, pp, grade: 'S', accuracy: '98.42' },
                  );
                  const label = `${style} ${id} ${order} ${score} ${mode} ${stagger} ${name}`;
                  const rows = rowsOf(found.bare);
                  const gaps = rows.flatMap(clearances);
                  if (gaps.length > 0 && gaps.every((one) => one.clear >= GAP - 1e-6)) {
                    compared += 1;
                    if (JSON.stringify(found.frame) !== JSON.stringify(found.bare)) {
                      differing.push(label);
                    }
                  }
                  // Wherever the name is above its least size, the gap is kept.
                  for (const one of rowsOf(found.frame).flatMap(clearances)) {
                    if (one.text.shrink > 0.4 + 1e-6 && one.clear < GAP - 1e-3) {
                      tight.push(`${label}: ${one.what} ${one.clear.toFixed(2)}`);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
    expect(differing).toEqual([]);
    expect(tight).toEqual([]);
  }, 600_000);

  it('keep the name and the value of the last Showcase card of a list of 8 cards stepped in by 40 px readable, in every font', () => {
    const smallest = { name: 1, value: 1 };
    const found: string[] = [];
    for (const [id, theme] of THEMES) {
      for (const order of ['pp', 'score'] as const) {
        for (const mode of ['top', 'follow']) {
          for (const name of ['Ana', 'Rival 22']) {
            const drawn = draw(
              'card',
              theme,
              { order, mode, stagger: 40, cards: 8 },
              { name, score: 987_654_321, pp: 12_345.6, grade: 'S', accuracy: '98.42' },
            );
            const rows = rowsOf(drawn.frame);
            const last = rows[rows.length - 1]!;
            const texts = new Map<string, Placed>();
            placed([last], -last.x, texts);
            smallest.name = Math.min(smallest.name, texts.get('name')!.shrink);
            smallest.value = Math.min(smallest.value, texts.get('value')!.shrink);
            for (const one of clearances(last)) {
              if (one.clear < GAP - 1e-3)
                found.push(`${id} ${order} ${mode} ${name}: ${one.what} ${one.clear.toFixed(2)}`);
            }
          }
        }
      }
    }
    expect(found).toEqual([]);
    // A name of up to eight characters keeps 0.6 of its size (the least that stays readable at
    // 19 px), a value half of its.
    expect(smallest.name).toBeGreaterThanOrEqual(0.6 - 1e-6);
    expect(smallest.value).toBeGreaterThanOrEqual(0.5 - 1e-6);
  }, 600_000);

  it('give fifteen of the widest letters and a ten-digit score room without overlap', () => {
    const found: string[] = [];
    for (const style of STYLES) {
      for (const [id, theme] of THEMES) {
        for (const order of ['pp', 'score'] as const) {
          for (const mode of ['top', 'follow']) {
            for (const stagger of [0, 18, 40]) {
              for (const grade of ['S', 'SS']) {
                const drawn = draw(
                  style,
                  theme,
                  { order, mode, stagger, cards: 8 },
                  {
                    name: 'WWWWWWWWWWWWWWW',
                    score: 2_147_483_647,
                    pp: 1234.5,
                    grade,
                    accuracy: '100.00',
                  },
                );
                for (const one of problems(drawn, drawn.frame)) {
                  found.push(`${style} ${id} ${order} ${mode} stagger ${stagger} ${grade}: ${one}`);
                }
              }
            }
          }
        }
      }
    }
    expect(found).toEqual([]);
  }, 600_000);

  it('draw every value of up to nine digits at its full size, the long ones smaller', () => {
    const sized: string[] = [];
    for (const style of STYLES) {
      for (const [id, theme] of THEMES) {
        for (const order of ['pp', 'score'] as const) {
          for (const [score, pp, whole] of [
            [987_654_321, 12_345.6, true],
            [999_999_999, 99_999.9, true],
            [2_147_483_647, 99_999.9, false],
          ] as const) {
            const drawn = draw(
              style,
              theme,
              { order, mode: 'top', stagger: 18 },
              { name: 'WWWWWWWWWWWWWWW', score, pp, grade: 'SS', accuracy: '100.00' },
            );
            const values = new Map<string, Placed>();
            placed(drawn.frame, 0, values);
            const shrink = values.get('value')!.shrink;
            if (whole !== (shrink === 1)) sized.push(`${style} ${id} ${order} ${score}: ${shrink}`);
          }
        }
      }
    }
    // A ten-digit score is the only one drawn smaller (a pp is never that long).
    expect(sized.filter((line) => !line.includes('pp 2147483647'))).toEqual([]);
  });
});
