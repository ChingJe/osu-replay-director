// The shadow of every built-in style, horizontal and vertical, HUD and cards: what a set one does
// to the frames that are drawn, and what the Text shadow row shows of the style's own.
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { letterItemShown } from '../src/style-packs/letter-defaults.ts';
import { drawnFrames } from '../src/style-packs/letter-frames.ts';
import { letterFactsOf } from '../src/style-packs/letter-reads.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { manifestOf } from '../src/style-packs/theme-reads.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { themeItemOf, withThemeItem } from '../src/theme/theme-items.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { BUILTIN_THEMES, isBuiltinThemeId } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';

const DRAWN = BUILTIN_STYLES.styles.filter(
  (style) => manifestOf(style) !== undefined && manifestOf(style)!.type !== 'thumbnail',
);

/** The theme a built-in style is drawn for, by the family in its id. */
function themeOf({ id }: StyleDefinition): ComponentTheme {
  const family = id.split('.')[1]!.split('-')[0]!;
  return isBuiltinThemeId(family)
    ? BUILTIN_THEMES[themeIdOfLook(family as LookId)]
    : BUILTIN_THEMES.classic;
}

const set = (theme: ComponentTheme, ...items: [ThemeItemId, unknown][]): ComponentTheme =>
  items.reduce((now, [item, value]) => withThemeItem(now, item, value as number), theme);

/** Parts no style writes. */
const shadowed = (theme: ComponentTheme, opacity = 0.57): ComponentTheme =>
  set(
    theme,
    ['textShadow', opacity],
    ['shadowDistance', 0.07],
    ['shadowBlur', 0.11],
    ['shadowAngle', 200],
    ['shadowColour', '#12ab34'],
  );

/** The texts of `nodes` that are drawn at all. */
function textsOf(nodes: readonly FrameNode[]): TextFrame[] {
  return nodes.flatMap((node) => {
    if (node.opacity === 0) return [];
    if (node.type === 'group') return textsOf(node.children);
    return node.type === 'text' && node.text !== '' ? [node] : [];
  });
}

const texts = (style: StyleDefinition, theme: ComponentTheme): TextFrame[] =>
  drawnFrames(manifestOf(style)!, {}, theme).flatMap(textsOf);

/** `frames` without what a shadow is allowed to change. */
const bare = (frames: unknown): unknown =>
  JSON.parse(
    JSON.stringify(frames, (key, value: unknown) =>
      key === 'shadow' || key === 'print' ? undefined : value,
    ),
  );

/** Whether the letters stand on a chip or a plate, which the program tags each text with. */
function isKept(text: TextFrame): boolean {
  const [tag] = Object.getOwnPropertySymbols(text).map(
    (symbol) => (text as unknown as Record<symbol, { kept?: boolean }>)[symbol]!,
  );
  return tag!.kept!;
}

describe('a set shadow on every built-in style', () => {
  it('is on the letters that stand on the picture itself, as set, and on no others', () => {
    // A style that writes no letters (a plain bar) has nothing to check.
    let checked = 0;
    for (const style of DRAWN) {
      const theme = shadowed(themeOf(style));
      const drawn = texts(style, theme);
      checked += drawn.length;
      for (const text of drawn) {
        if (isKept(text)) {
          expect([style.id, text.text, text.shadow]).toEqual([style.id, text.text, null]);
          continue;
        }
        const { shadow, size } = text;
        const distance = 0.07 * size;
        expect([style.id, text.text, shadow?.themed]).toEqual([style.id, text.text, true]);
        expect(shadow!.x).toBeCloseTo(distance * Math.cos((200 * Math.PI) / 180), 9);
        expect(shadow!.y).toBeCloseTo(distance * Math.sin((200 * Math.PI) / 180), 9);
        expect(shadow!.blur).toBeCloseTo(Math.min(32, 0.11 * size), 9);
        expect(shadow!.colour).toEqual({ kind: 'colour', r: 18, g: 171, b: 52, a: 0.57 });
      }
    }
    expect(checked).toBeGreaterThan(DRAWN.length);
  });

  it('is on no letters that stand on the plate another text draws for them', () => {
    // The rating of the beatmap card stands on the plate of an unseen copy of it.
    let plates = 0;
    for (const style of DRAWN) {
      const drawn = texts(style, shadowed(themeOf(style)));
      for (const under of drawn) {
        if (under.plate?.fill == null || under.colour.a > 0) continue;
        for (const text of drawn) {
          const same = text.text === under.text && text.x === under.x && text.y === under.y;
          if (!same || text.colour.a === 0) continue;
          plates += 1;
          expect([style.id, text.id, text.shadow]).toEqual([style.id, text.id, null]);
        }
      }
    }
    expect(plates).toBeGreaterThan(0);
  });

  it('at 0 leaves no text a shadow, hard shadows and chips included', () => {
    for (const style of DRAWN) {
      const left = texts(style, shadowed(themeOf(style), 0)).filter((text) => text.shadow !== null);
      expect([style.id, left.map((text) => text.text)]).toEqual([style.id, []]);
    }
  });

  it('moves and resizes nothing', () => {
    for (const style of DRAWN) {
      const manifest = manifestOf(style)!;
      const theme = themeOf(style);
      // A second print moves from `shadow` to `print`; everything else is as it was.
      const before = bare(drawnFrames(manifest, {}, theme));
      for (const opacity of [0, 0.57]) {
        const after = bare(drawnFrames(manifest, {}, shadowed(theme, opacity)));
        expect(after, style.id).toEqual(before);
      }
    }
  });

  it('keeps the second ink of the Riso prints, and it alone is a print', () => {
    const printed = DRAWN.filter((style) =>
      texts(style, shadowed(themeOf(style), 0)).some((text) => text.print !== undefined),
    ).map((style) => style.id);
    expect(printed.sort()).toEqual([
      'builtin:accuracy.riso-pair',
      'builtin:accuracy.riso-pair-vertical',
      'builtin:beatmapCard.riso',
      'builtin:playerCard.riso',
    ]);
    for (const id of printed) {
      const style = BUILTIN_STYLES.get(id)!;
      const own = texts(style, themeOf(style)).filter((text) => text.shadow !== null);
      const prints = texts(style, shadowed(themeOf(style), 0)).filter((text) => text.print);
      expect(prints.map((text) => [text.text, text.print])).toEqual(
        own.map((text) => [text.text, text.shadow]),
      );
    }
  });
});

describe('the Text shadow row of every built-in style', () => {
  /** The strength under the largest letters that have a shadow of the style's, as drawn. */
  function drawnStrength(style: StyleDefinition, theme: ComponentTheme): number {
    // A set strength moves a second print away from `shadow`: what is left unset is not one.
    const prints = new Set(
      texts(style, shadowed(theme, 0))
        .filter((text) => text.print !== undefined)
        .map((text) => text.text),
    );
    const [largest] = texts(style, theme)
      .filter((text) => !prints.has(text.text) && text.shadow !== null)
      .filter((text) => text.shadow!.colour.a > 0 && (text.colour.a > 0 || text.gradient))
      .sort((a, b) => b.size - a.size);
    return Math.round(100 * (largest?.shadow?.colour.a ?? 0)) / 100;
  }

  const shown = (style: StyleDefinition, theme: ComponentTheme): unknown =>
    letterItemShown(theme, letterFactsOf(style, {}, theme), themeItemOf('textShadow')!);

  it('shows the style’s own strength while unset', () => {
    const some = new Set<unknown>();
    for (const style of DRAWN) {
      const theme = themeOf(style);
      expect([style.id, shown(style, theme)]).toEqual([style.id, drawnStrength(style, theme)]);
      some.add(shown(style, theme));
    }
    expect(some.size).toBeGreaterThan(2);
    expect(some).toContain(0);
  });

  it('follows the old strength of the Classic styles, as their frames do', () => {
    const style = BUILTIN_STYLES.get('builtin:score.small')!;
    expect(shown(style, BUILTIN_THEMES.classic)).toBe(0.7);
    const none = { ...BUILTIN_THEMES.classic, text: { ...BUILTIN_THEMES.classic.text, shadow: 0 } };
    expect(shown(style, none)).toBe(0);
  });

  it('shows the set strength once set, whatever the style draws', () => {
    for (const style of DRAWN) {
      expect([style.id, shown(style, shadowed(themeOf(style)))]).toEqual([style.id, 0.57]);
    }
  });
});
