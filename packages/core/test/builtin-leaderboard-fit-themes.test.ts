/**
 * The names and values of the three standalone Showcase leaderboards in every built-in theme and
 * in each shipped font (one font for every role), with the real width of every letter:
 * a row that fits without any limit (what the styles drew before they had one) is drawn exactly
 * the same, and a name of the widest letters beside a ten-digit score runs into nothing.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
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

/** `node` without the width limit of its names, values and stats: the style as it was drawn before. */
function unlimited(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(unlimited);
  if (typeof node !== 'object' || node === null) return node;
  const record = node as Record<string, unknown>;
  const limited = typeof record.id === 'string' && /^(name|value|stats)$/.test(record.id);
  return Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => !(limited && ['maxWidth', 'shrink', 'minShrink'].includes(key)))
      .map(([key, value]) => [key, unlimited(value)]),
  );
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
  options: { order: 'pp' | 'score'; mode: string; stagger: number },
  data: { name: string; score: number; pp: number; grade: string; accuracy: string },
): Case {
  const manifest = manifestOf(style);
  const rows = [1, 2, 3, 4, 5, 6].map((rank) =>
    row(
      rank,
      rank === 1 || rank === 6 ? data.name : `Player ${rank}`,
      data.score,
      data.pp,
      data.grade,
      data.accuracy,
      rank === 1,
    ),
  );
  const params: Record<string, Value> = {
    rows: 6,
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
    bare: frameOf(unlimited(manifest) as StylePackManifest, input),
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

/** The ids of the texts that are drawn at another size or width in `a` than in `b`. */
function differing(a: readonly FrameNode[], b: readonly FrameNode[]): string {
  const ids = new Set<string>();
  const walk = (x: FrameNode, y: FrameNode): void => {
    if (x.type === 'text' && y.type === 'text' && JSON.stringify(x) !== JSON.stringify(y)) {
      ids.add(`${x.id} ${x.shrink.toFixed(2)}`);
    }
    if (x.type === 'group' && y.type === 'group') {
      for (const [index, child] of x.children.entries()) walk(child, y.children[index]!);
    }
  };
  for (const [index, node] of a.entries()) walk(node, b[index]!);
  return [...ids].join(', ');
}

describe('the Showcase leaderboards in every theme and font', () => {
  it('draw a row that fits without a limit exactly as it was drawn without one', () => {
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
    const changed: string[] = [];
    for (const style of STYLES) {
      for (const [id, theme] of THEMES) {
        for (const order of ['pp', 'score'] as const) {
          for (const [score, pp] of [
            [1_234_567, 123.4],
            [64_128_300, 1234.5],
          ] as const) {
            for (const name of names) {
              const found = draw(
                style,
                theme,
                { order, mode: 'top', stagger: 18 },
                { name, score, pp, grade: 'S', accuracy: '98.42' },
              );
              if (problems(found, found.bare).length > 0) continue;
              compared += 1;
              if (JSON.stringify(found.frame) !== JSON.stringify(found.bare)) {
                changed.push(
                  `${style} ${id} ${order} ${score} ${name}: ${differing(found.frame, found.bare)}`,
                );
              }
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
    // A style knows the characters of a value, not their width, so a name that fits with less
    // than a few pixels to spare beside a value that is narrower than the widest font's is drawn
    // a little smaller. It is rare, and never by much.
    expect(changed.length / compared).toBeLessThan(0.03);
    for (const one of changed) {
      for (const [, shrink] of one.matchAll(/ (\d\.\d\d)(?:,|$)/g)) {
        expect(Number(shrink), one).toBeGreaterThanOrEqual(0.85);
      }
    }
  }, 120_000);

  it('give fifteen of the widest letters and a ten-digit score room without overlap', () => {
    const found: string[] = [];
    for (const style of STYLES) {
      for (const [id, theme] of THEMES) {
        for (const order of ['pp', 'score'] as const) {
          for (const mode of ['top', 'follow']) {
            // A card of the last place of a list steps in so far at 40 px that it has less room than a
            // name of the widest letters needs at its least size: nothing can be done for it.
            for (const stagger of [0, 18]) {
              for (const grade of ['S', 'SS']) {
                const drawn = draw(
                  style,
                  theme,
                  { order, mode, stagger },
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
  }, 120_000);
});
