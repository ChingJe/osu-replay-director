// End-to-end check that the rank of a leaderboard is not squeezed unless it has three digits: the
// ranks of the built-in leaderboard styles are drawn in a room (`maxWidth`) that a rank of two
// digits must fit in whatever the theme, in the fixed top rows and in the window that follows the
// play alike (both lists draw the same text). A rank of three digits is squeezed to a narrower
// room that leaves a gap before the name, and it is not squeezed to less than half its width. The
// widths are measured in the application's window with the fonts it ships, for every rank from 0
// to 999 and for the themes the styles come with (the classic and the director themes and the
// theme of each set).
import { BUILTIN_PACKS, FONT_IDS } from '@ord/core';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import type { FontId } from '@ord/core';
import { VERTICAL_LOOKS } from '../packages/core/test/vertical-fixtures.ts';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;
let page: Page;

/** A theme as far as a rank's text is concerned: its fonts by role, its letter spacing, its upper case. */
interface TextTheme {
  readonly name: string;
  readonly fonts: Readonly<Record<'display' | 'body' | 'numbers', FontId>>;
  readonly letterSpacing: number;
  readonly uppercase: boolean;
}

/** The leaderboards that belong to no look (their ids are those of the manifests); each has texts for the rank. */
const RANK_STYLES_OF_NO_LOOK = [
  'builtin:leaderboard.avatar',
  'builtin:leaderboard.classic',
  'builtin:leaderboard.compact',
];

/** The optional styles of a look's leaderboard: they draw the look's board, and its rank texts, as it is. */
const RANK_STYLES_OF_VARIANTS = LOOK_IDS.map((look) => `builtin:leaderboard.${look}-chase`);

/** The strips that show the place of the play alone: one text for the rank, in no list of rows. */
const RANK_STRIPS = VERTICAL_LOOKS.map((look) => `builtin:leaderboard.${look}-vertical`);

/** The themes the styles come with (see `theme/theme.ts`): the fonts and text settings of each. */
const THEMES: readonly TextTheme[] = [
  ['classic', 'outfit', 'inter', 'inter', 0, false],
  ['director', 'saira-semi-condensed', 'saira-semi-condensed', 'saira-semi-condensed', 0.08, true],
  ['arc', 'nunito', 'nunito', 'nunito', 0.06, false],
  ['block', 'saira-semi-condensed', 'saira-semi-condensed', 'saira-semi-condensed', 0.12, true],
  ['hairline', 'newsreader', 'outfit', 'outfit', 0.2, true],
  ['arcade', 'nunito', 'nunito', 'nunito', 0.04, false],
  ['riso-2', 'nunito', 'outfit', 'nunito', 0.14, true],
  ['visor', 'jetbrains-mono', 'jetbrains-mono', 'jetbrains-mono', 0.16, true],
  ['facet', 'outfit', 'outfit', 'outfit', 0.1, true],
].map(([name, display, body, numbers, letterSpacing, uppercase]) => ({
  name: name as string,
  fonts: { display, body, numbers } as TextTheme['fonts'],
  letterSpacing: letterSpacing as number,
  uppercase: uppercase as boolean,
}));

/** The CSS family of a font (see `render/hud/font.ts`). */
const FAMILY: Record<FontId, string> = {
  inter: 'Inter',
  outfit: 'Outfit',
  'saira-semi-condensed': 'Saira Semi Condensed',
  nunito: 'Nunito',
  newsreader: 'Newsreader',
  'jetbrains-mono': 'JetBrains Mono',
};

/** What a rank's text is drawn in, from the manifest's node (simple values only). */
interface RankText {
  readonly style: string;
  readonly node: string;
  readonly text: (rank: number) => string;
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
  readonly letterSpacing: number | null;
  readonly uppercase: boolean;
  /** The room of a rank of one or two digits, and the narrower room of one of three. */
  readonly maxWidth: number;
  readonly tightWidth: number;
}

/**
 * The room a rank has: `(item.rank ?? 0) >= 100 ? <tight> : <room>` (see `rankRoom`), one number,
 * or `var(--gemFacets) ? <on> : <off>`, where the narrower of the two is checked.
 */
function roomsOf(value: unknown): { room: number; tight: number } {
  if (typeof value === 'number') return { room: value, tight: value };
  const gem = /^var\(--gemFacets\) \? ([\d.]+) : ([\d.]+)$/.exec(String(value));
  if (gem !== null) return roomsOf(Math.min(Number(gem[1]), Number(gem[2])));
  const match = /^\(item\.rank \?\? 0\) >= 100 \? ([\d.]+) : ([\d.]+)$/.exec(String(value));
  expect(match, `a rank room this check knows: ${String(value)}`).not.toBeNull();
  return { tight: Number(match![1]), room: Number(match![2]) };
}

type Node = Record<string, unknown>;

/** Every text node with id `rank` or `rank-follow` in `node` and below. */
function rankNodes(node: unknown, found: Node[] = []): Node[] {
  if (Array.isArray(node)) {
    for (const child of node) rankNodes(child, found);
  } else if (typeof node === 'object' && node !== null) {
    const entry = node as Node;
    if (entry.type === 'text' && (entry.id === 'rank' || entry.id === 'rank-follow')) {
      found.push(entry);
    }
    for (const value of Object.values(entry)) rankNodes(value, found);
  }
  return found;
}

/** The text of a rank the style writes: `#12`, `12` or `12` padded to two. */
function textOf(template: string): (rank: number) => string {
  if (template.includes("'#' + item.rank.text")) return (rank) => `#${rank}`;
  if (template.includes('pad(item.rank, 2)')) return (rank) => String(rank).padStart(2, '0');
  expect(template, 'a rank text this check knows').toContain('item.rank.text');
  return String;
}

function rankTexts(): RankText[] {
  const texts: RankText[] = [];
  for (const { manifest } of BUILTIN_PACKS) {
    if (manifest.type !== 'leaderboard') continue;
    for (const node of rankNodes(manifest.root)) {
      const spacing = node.letterSpacing;
      texts.push({
        style: manifest.id,
        node: String(node.id),
        text: textOf(String(node.text)),
        font: String(node.font),
        size: node.size as number,
        weight: node.weight as number,
        italic: node.italic === true,
        letterSpacing:
          spacing === undefined
            ? 0
            : spacing === `theme.letterSpacing * ${String(node.size)}`
              ? null
              : NaN,
        uppercase: node.uppercase === 'theme.uppercase',
        maxWidth: roomsOf(node.maxWidth).room,
        tightWidth: roomsOf(node.maxWidth).tight,
      });
    }
  }
  return texts;
}

/** The family list of a `font` value of a node under `theme`. */
function familyOf(font: string, theme: TextTheme): string {
  const role = /^theme\.(display|body|numbers)$/.exec(font)?.[1] as
    keyof TextTheme['fonts'] | undefined;
  const id = role === undefined ? (font as FontId) : theme.fonts[role];
  return `"${FAMILY[id]}", "Inter", sans-serif`;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('the rank of a built-in leaderboard', () => {
  it('has a node for each style in each list, with values this check can read', () => {
    const texts = rankTexts();
    // Each look's leaderboard has a text for the rank in the fixed rows and one in the window.
    const styles = new Set(texts.map((text) => text.style));
    for (const look of LOOK_IDS) {
      expect(styles, look).toContain(`builtin:leaderboard.${look}`);
    }
    // The leaderboards that belong to no look are the ones of `RANK_STYLES_OF_NO_LOOK`, and each
    // has its rank texts like the look's own (checked in the loop below).
    const withoutLook = [...styles].filter(
      (style) =>
        !LOOK_IDS.some((look) => style === `builtin:leaderboard.${look}`) &&
        !RANK_STYLES_OF_VARIANTS.includes(style) &&
        !RANK_STRIPS.includes(style),
    );
    expect(withoutLook.sort()).toEqual(RANK_STYLES_OF_NO_LOOK);
    for (const style of RANK_STYLES_OF_VARIANTS) expect(styles, style).toContain(style);
    for (const style of RANK_STRIPS) expect(styles, style).toContain(style);
    for (const style of styles) {
      const count = RANK_STRIPS.includes(style) ? 1 : 2;
      expect(texts.filter((text) => text.style === style).length, style).toBe(count);
    }
    for (const text of texts) {
      expect(Number.isNaN(text.letterSpacing), `${text.style} ${text.node}`).toBe(false);
      expect(Number.isFinite(text.maxWidth), `${text.style} ${text.node}`).toBe(true);
      expect(text.tightWidth, `${text.style} ${text.node}`).toBeLessThanOrEqual(text.maxWidth);
    }
  });

  /** The width of each rank from `from` up to (not including) `to` as `text` writes it in `theme`. */
  async function widthsOf(text: RankText, theme: TextTheme, from: number, to: number) {
    const family = familyOf(text.font, theme);
    const spacing = (text.letterSpacing === null ? theme.letterSpacing : 0) * text.size;
    const shown = Array.from({ length: to - from }, (_, index) => {
      const written = text.text(from + index);
      return text.uppercase && theme.uppercase ? written.toUpperCase() : written;
    });
    return page.evaluate(
      async ({ family, size, weight, italic, spacing, shown }) => {
        const font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
        await document.fonts.load(font, shown.join(''));
        const context = document.createElement('canvas').getContext('2d')!;
        context.font = font;
        return shown.map(
          (written) => context.measureText(written).width + spacing * [...written].length,
        );
      },
      { family, size: text.size, weight: text.weight, italic: text.italic, spacing, shown },
    );
  }

  it.each(THEMES)(
    'fits ranks of one and two digits in its room, without a squeeze, in the $name theme',
    async (theme) => {
      const widest: { text: RankText; width: number; rank: number }[] = [];
      for (const text of rankTexts()) {
        const measured = await widthsOf(text, theme, 0, 100);
        const top = Math.max(...measured);
        widest.push({ text, width: top, rank: measured.indexOf(top) });
      }
      const squeezed = widest
        .filter(({ text, width }) => width > text.maxWidth)
        .map(
          ({ text, width, rank }) =>
            `${text.style} ${text.node}: ${width.toFixed(1)} px for rank ${rank}, room ${text.maxWidth}`,
        );
      expect(squeezed).toEqual([]);
    },
  );

  it.each(THEMES)(
    'squeezes ranks of three digits to their narrower room, by no more than half, in the $name theme',
    async (theme) => {
      const lines: string[] = [];
      const tooNarrow: string[] = [];
      for (const text of rankTexts().filter((entry) => entry.node === 'rank')) {
        const measured = await widthsOf(text, theme, 100, 1000);
        const widest = Math.max(...measured);
        // A rank wider than its narrower room is squeezed to it: by this share of its width.
        const share = Math.min(1, text.tightWidth / widest);
        lines.push(
          `${text.style}: ${widest.toFixed(1)} px to ${text.tightWidth} (${(share * 100).toFixed(0)} %)`,
        );
        if (share < 0.5) tooNarrow.push(lines.at(-1)!);
      }
      console.info(`three-digit ranks in the ${theme.name} theme\n${lines.join('\n')}`);
      expect(tooNarrow).toEqual([]);
    },
  );

  it.each(THEMES)(
    'squeezes ranks of four digits in a strip by no more than half, in the $name theme',
    async (theme) => {
      for (const text of rankTexts().filter(({ style }) => RANK_STRIPS.includes(style))) {
        const widest = Math.max(...(await widthsOf(text, theme, 1000, 10_000)));
        console.info(`${text.style}: ${widest.toFixed(1)} px to ${text.tightWidth}`);
        expect(text.tightWidth / widest, text.style).toBeGreaterThanOrEqual(0.5);
      }
    },
  );

  it('is known for every font the application ships (for the log, not a limit)', async () => {
    // The widest two-digit rank of each style in each font, so that a widening is chosen with the numbers at hand.
    const lines: string[] = [];
    for (const text of rankTexts().filter((entry) => entry.node === 'rank')) {
      const row: string[] = [];
      for (const id of FONT_IDS) {
        const family = `"${FAMILY[id]}", "Inter", sans-serif`;
        const width = await page.evaluate(
          async ({ family, size, weight, italic, shown }) => {
            const font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
            await document.fonts.load(font, shown.join(''));
            const context = document.createElement('canvas').getContext('2d')!;
            context.font = font;
            return Math.max(...shown.map((written) => context.measureText(written).width));
          },
          {
            family,
            size: text.size,
            weight: text.weight,
            italic: text.italic,
            shown: Array.from({ length: 100 }, (_, rank) => text.text(rank)),
          },
        );
        row.push(`${id} ${width.toFixed(1)}`);
      }
      lines.push(`${text.style} (room ${text.maxWidth}): ${row.join(', ')}`);
    }
    console.info(`widest two-digit ranks\n${lines.join('\n')}`);
    expect(lines).toHaveLength(
      LOOK_IDS.length +
        RANK_STYLES_OF_NO_LOOK.length +
        RANK_STYLES_OF_VARIANTS.length +
        RANK_STRIPS.length,
    );
  });
});
