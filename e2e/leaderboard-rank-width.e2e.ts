// End-to-end check that the rank of a leaderboard is not squeezed unless it has three digits: the
// ranks of the built-in leaderboard styles are drawn in a room (`maxWidth`) that a rank of two
// digits must fit in whatever the theme, in the fixed top rows and in the window that follows the
// play alike (both lists draw the same text). The width is measured in the application's window
// with the fonts it ships, for every rank from 0 to 99 and for the themes the styles come with
// (the classic and the director themes and the theme of each set).
import { BUILTIN_PACKS, FONT_IDS } from '@ord/core';
import type { FontId } from '@ord/core';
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

/** The themes the styles come with (see `theme/theme.ts`): the fonts and text settings of each. */
const THEMES: readonly TextTheme[] = [
  ['classic', 'outfit', 'inter', 'inter', 0, false],
  ['director', 'saira-semi-condensed', 'saira-semi-condensed', 'saira-semi-condensed', 0.08, true],
  ['arc', 'nunito', 'nunito', 'nunito', 0.06, false],
  ['block', 'saira-semi-condensed', 'saira-semi-condensed', 'saira-semi-condensed', 0.12, true],
  ['hairline', 'newsreader', 'outfit', 'outfit', 0.2, true],
  ['arcade', 'nunito', 'nunito', 'nunito', 0.04, false],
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
  readonly maxWidth: number;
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
        maxWidth: node.maxWidth as number,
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
    // Seven styles have a text for the rank (the cards write it in the line under the name), one
    // in the fixed rows and one in the window of each.
    expect(new Set(texts.map((text) => text.style)).size).toBe(7);
    expect(texts).toHaveLength(14);
    for (const text of texts) {
      expect(Number.isNaN(text.letterSpacing), `${text.style} ${text.node}`).toBe(false);
      expect(Number.isFinite(text.maxWidth), `${text.style} ${text.node}`).toBe(true);
    }
  });

  it.each(THEMES)(
    'fits ranks of one and two digits in its room, without a squeeze, in the $name theme',
    async (theme) => {
      const widest: { text: RankText; width: number; rank: number }[] = [];
      for (const text of rankTexts()) {
        const family = familyOf(text.font, theme);
        const spacing = (text.letterSpacing === null ? theme.letterSpacing : 0) * text.size;
        const shown = Array.from({ length: 100 }, (_, rank) => {
          const written = text.text(rank);
          return text.uppercase && theme.uppercase ? written.toUpperCase() : written;
        });
        const measured = await page.evaluate(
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
    expect(lines).toHaveLength(7);
  });
});
