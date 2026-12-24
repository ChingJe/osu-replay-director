// The outline a theme gives the texts of a style pack: its width, colour and which texts keep the
// style's own.
import { describe, expect, it } from 'vitest';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

/** Arc's surface is dark: `#101216` or close to it. */
const SURFACE = ARC_THEME.colours.surface;

function themed(width?: number, colour?: string, surface?: string): ComponentTheme {
  let theme = surface === undefined ? ARC_THEME : withThemeItem(ARC_THEME, 'surface', surface);
  if (width !== undefined) theme = withThemeItem(theme, 'textOutline', width);
  if (colour !== undefined) theme = withThemeItem(theme, 'textOutlineColour', colour);
  return theme;
}

/** A text of 50 px (a character is 25 px wide) under `theme`. */
function text(node: Json, theme: ComponentTheme, type = 'score'): TextFrame {
  const whole = { box: { width: 1280, height: 720, resize: 'scale' }, place: { x: 0, y: 0 } };
  const manifest = packWith(
    {
      formatVersion: 5,
      root: [{ type: 'text', text: 'abcd', size: 50, ...node }],
      ...(type === 'thumbnail' ? whole : {}),
    },
    type,
  );
  return only(frameOf(manifest, { theme: Object.fromEntries(themeValues(theme)) }), 'text');
}

const hex = ({ r, g, b }: { r: number; g: number; b: number }): string =>
  `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

const OWN = { width: 3, colour: '#ff0000' };

describe('a theme without an outline', () => {
  it('has no name for one, so that every text is as the style wrote it', () => {
    expect([...themeValues(ARC_THEME).keys()].filter((name) => name.includes('outline'))).toEqual(
      [],
    );
    const frame = text({ outline: OWN }, ARC_THEME);
    expect(frame.outline).toEqual({ width: 3, colour: expect.objectContaining({ r: 255 }) });
  });
});

describe('a thumbnail', () => {
  it('takes no outline from the theme', () => {
    expect(text({ colour: '#ffffff' }, themed(0.08), 'thumbnail').outline).toBeUndefined();
  });
});

describe('a width of 0', () => {
  it('takes the style’s own outline away, a chip’s and a plate’s too', () => {
    for (const node of [{}, { onChip: true }, { plate: { fill: '#ffffff' } }]) {
      const frame = text({ outline: OWN, ...node }, themed(0));
      expect(frame).not.toHaveProperty('outline');
    }
  });

  it('leaves a text without one as it was', () => {
    expect(text({}, themed(0))).toEqual(text({}, ARC_THEME));
  });
});

describe('a width above 0', () => {
  it('is that share of the letter height, in place of the style’s own', () => {
    expect(text({}, themed(0.08)).outline!.width).toBe(4);
    expect(text({ size: 100 }, themed(0.08)).outline!.width).toBe(8);
    expect(text({ outline: OWN }, themed(0.08)).outline!.width).toBe(4);
  });

  it('takes no room: nothing else of the text changes', () => {
    const node = { maxWidth: 60, shadow: { x: 2, y: 2, blur: 0, colour: '#000000' } };
    const { outline, ...rest } = text(node, themed(0.12));
    expect(outline).toBeDefined();
    expect(rest).toEqual(text(node, ARC_THEME));
  });

  it('is never under 1 px as drawn, a shrunk text included', () => {
    expect(text({ size: 8 }, themed(0.01)).outline!.width).toBe(1);
    // Half the size in both directions: 2 px of the text's picture are 1 px of the frame.
    const shrunk = text({ size: 8, maxWidth: 8, shrink: 'both' }, themed(0.01));
    expect(shrunk.shrink).toBe(0.5);
    expect(shrunk.outline!.width).toBe(2);
    // Squeezed in width only, the text is as high as it was.
    expect(text({ size: 8, maxWidth: 8 }, themed(0.01)).outline!.width).toBe(1);
  });

  it('is drawn with the glyphs in one picture, unless another effect needs layers', () => {
    expect(text({}, themed(0.08)).outline!.joined).toBe(true);
    const glow = { blur: 4, colour: '#ffffff', strength: 1 };
    expect(text({ glow }, themed(0.08)).outline).not.toHaveProperty('joined');
    expect(text({ tint: '#808080' }, themed(0.08)).outline).not.toHaveProperty('joined');
    const gradient = 'linear-gradient(90deg, #ffffff, #000000)';
    expect(text({ colour: gradient }, themed(0.08)).outline).not.toHaveProperty('joined');
    // The style's own outline stays in its layer.
    expect(text({ outline: OWN }, ARC_THEME).outline).not.toHaveProperty('joined');
  });
});

describe('the colour of the outline', () => {
  const colourOf = (node: Json, theme: ComponentTheme): string =>
    hex(text(node, theme).outline!.colour);

  it('is the surface colour, without the plate’s opacity', () => {
    const { colour } = text({ colour: '#ffffff' }, themed(0.08)).outline!;
    expect(hex(colour)).toBe(SURFACE);
    expect(colour.a).toBe(1);
  });

  it('is black or white where the surface is within 2:1 of the text’s colour', () => {
    expect(colourOf({ colour: '#222222' }, themed(0.08))).toBe('#ffffff');
    const light = themed(0.08, undefined, '#f2f2f2');
    expect(colourOf({ colour: '#ffffff' }, light)).toBe('#000000');
    expect(colourOf({ colour: '#101010' }, light)).toBe('#f2f2f2');
    // The colour the letters show, a tint taken into account.
    expect(colourOf({ colour: '#ffffff', tint: '#181818' }, themed(0.08))).toBe('#ffffff');
    // One end of a gradient is enough.
    const gradient = 'linear-gradient(90deg, #ffffff, #202020)';
    expect(colourOf({ colour: gradient }, themed(0.08))).not.toBe(SURFACE);
  });

  it('turns from the surface at 2:1, not before and not after', () => {
    // Greys 1.8 and 2.2 times as light as the surface.
    expect(colourOf({ colour: '#404040' }, themed(0.08))).not.toBe(SURFACE);
    expect(colourOf({ colour: '#4c4c4c' }, themed(0.08))).toBe(SURFACE);
  });

  it('is the colour chosen, whatever it is against', () => {
    expect(colourOf({ colour: '#ffffff' }, themed(0.08, '#fefefe'))).toBe('#fefefe');
  });

  it('fades with the text', () => {
    expect(text({ colour: '#ffffff80' }, themed(0.08)).outline!.colour.a).toBeCloseTo(128 / 255);
  });
});

describe('a text on something of the style’s own colour', () => {
  it('keeps the style’s outline, or none', () => {
    for (const node of [{ onChip: true }, { plate: { fill: '#ffcc00' } }]) {
      expect(text(node, themed(0.08))).not.toHaveProperty('outline');
      expect(text({ ...node, outline: OWN }, themed(0.08)).outline!.width).toBe(3);
    }
  });

  it('is told by an expression where the chip comes and goes', () => {
    expect(text({ onChip: '1 > 0' }, themed(0.08))).not.toHaveProperty('outline');
    expect(text({ onChip: '1 < 0' }, themed(0.08)).outline!.width).toBe(4);
  });

  it('is outlined while its plate cannot be seen', () => {
    const frame = text({ plate: { fill: '#ffcc0000' } }, themed(0.08));
    expect(frame.outline!.width).toBe(4);
  });

  it('is not part of the frame tree', () => {
    expect(text({ onChip: true }, ARC_THEME)).toEqual(text({}, ARC_THEME));
  });

  it('is said by a pack of format version 5, with a boolean', () => {
    const errors = (formatVersion: number, onChip: unknown): string[] => {
      const root = [{ type: 'text', text: 'a', onChip }];
      const result = validateStylePack({ ...minimalPack(), formatVersion, root }, ['style.json']);
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(errors(5, true)).toEqual([]);
    expect(errors(4, true).join()).toContain('onChip');
    expect(errors(5, 'yes please').join()).toContain('onChip');
  });
});
