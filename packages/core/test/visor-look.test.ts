/**
 * What makes the Visor look the Visor look: every text in the one monospaced face (JetBrains
 * Mono), so every figure is as wide as every other, and every bracket of its HUD inside the box
 * of its element (the shapes of every look are checked inside their boxes by
 * `set-packs-coverage.test.ts`; the card and thumbnail brackets by `card-packs.test.ts` and the
 * thumbnail tests, which loop over all looks).
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { THUMBNAIL_LOOKS } from '../src/style-packs/builtin/thumbnails/thumbnail-set-looks.ts';
import { BUILTIN_THEMES, FONT_ROLES } from '../src/theme/theme.ts';
import { lookFigures } from '../src/style-packs/builtin/cards/look-faces.ts';

const TEXT = {
  text: '',
  size: 100,
  weight: 600,
  letterSpacing: 0,
  tabular: false,
  shadowDistance: 0,
} as const;

describe('the Visor look', () => {
  const theme = BUILTIN_THEMES.visor;

  it('draws every role of its theme in JetBrains Mono', () => {
    for (const role of FONT_ROLES) expect(theme.fonts[role], role).toBe('jetbrains-mono');
  });

  it('has figures of one width: every digit, the comma and the point are as wide as a letter', () => {
    const measurer = fontMeasurer(theme.fonts);
    for (const role of FONT_ROLES) {
      for (const weight of [500, 600, 700]) {
        const widths = [...'0123456789,.%#abW'].map(
          (character) => measurer.measure({ ...TEXT, text: character, font: role, weight }).width,
        );
        expect(new Set(widths.map((width) => width.toFixed(3))).size, `${role} ${weight}`).toBe(1);
        // The face's advance is 0.6 em, which the cards' size estimates are made from.
        expect(widths[0]! / TEXT.size, `${role} ${weight}`).toBeCloseTo(0.6, 3);
      }
    }
  });

  it('states the width of its figures as that advance in the cards', () => {
    const card = CARD_LOOKS.find((look) => look.id === 'visor')!;
    expect(lookFigures(card)).toEqual({ digit: 0.6, average: 0.6, comma: 0.6 });
  });

  it('has no ink in its tokens: its HUD is drawn in the theme’s colours', () => {
    expect(SETS.find((set) => set.id === 'visor')!.ink).toBeNull();
  });

  it('writes its thumbnail’s plates and text edge in the theme’s surface colour', () => {
    const look = THUMBNAIL_LOOKS.visor;
    expect(look.outline?.colour).toBe('theme.surfaceSolid');
    expect(look.pill.fill).toContain('theme.surfaceSolid');
    expect(look.bracket.kind).toBe('bracket');
  });
});
