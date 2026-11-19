/**
 * What a style pack's expressions read besides the play: its parameters (the option values of
 * the element, as `var(--key)`) and the component theme (`theme.accent`, `theme.body`, …), both
 * as the runtime's values.
 */

import { colourOfHex } from '@ord/core';
import type { ComponentTheme, Colour, OptionValues, StylePackManifest, Value } from '@ord/core';

function themeColour(hex: string, alpha = 1): Colour {
  const colour = colourOfHex(hex)!;
  return alpha === 1 ? colour : { ...colour, a: alpha };
}

/**
 * The theme's names as values: colours (the plate's `surface` and `border` with their opacity,
 * as the widgets' plates have them, and the surface without it and its opacity on its own) and
 * the three font roles, which stand for the role itself (the drawing resolves a role to the
 * theme's font).
 */
export function themeValues(theme: Readonly<ComponentTheme>): Map<string, Value> {
  const { colours } = theme;
  return new Map<string, Value>([
    ['theme.accent', themeColour(theme.accent)],
    ['theme.text', themeColour(colours.text)],
    ['theme.muted', themeColour(colours.muted)],
    ['theme.surface', themeColour(colours.surface, colours.surfaceAlpha)],
    ['theme.surfaceSolid', themeColour(colours.surface)],
    ['theme.surfaceAlpha', colours.surfaceAlpha],
    ['theme.border', themeColour(colours.border, colours.borderAlpha)],
    ['theme.judgement.great', themeColour(colours.judgement.great)],
    ['theme.judgement.ok', themeColour(colours.judgement.ok)],
    ['theme.judgement.meh', themeColour(colours.judgement.meh)],
    ['theme.judgement.miss', themeColour(colours.judgement.miss)],
    ['theme.plate', theme.plate],
    ['theme.shadow', theme.text.shadow],
    ['theme.letterSpacing', theme.text.letterSpacing],
    ['theme.uppercase', theme.text.uppercaseLabels],
    ['theme.display', 'display'],
    ['theme.body', 'body'],
    ['theme.numbers', 'numbers'],
  ]);
}

type StyleParam = NonNullable<StylePackManifest['params']>[number];

function paramValue(
  param: StyleParam,
  given: OptionValues[string] | undefined,
  theme: Readonly<ComponentTheme>,
  assets: ReadonlySet<string>,
): Value {
  const value = given ?? param.default;
  switch (param.kind) {
    case 'colour': {
      const text = String(value);
      if (text === 'accent') return themeColour(theme.accent);
      if (text === 'text') return themeColour(theme.colours.text);
      if (text === 'muted') return themeColour(theme.colours.muted);
      return colourOfHex(text);
    }
    case 'image': {
      const id = String(value);
      return assets.has(id) ? { kind: 'image', source: 'pack', id } : null;
    }
    case 'asset': {
      // A file of the user's library by its hash; none while no file is chosen.
      const id = String(value);
      return id === '' ? null : { kind: 'image', source: 'library', id };
    }
    case 'number':
      return Number(value);
    case 'boolean':
      return value === true;
    default:
      return String(value);
  }
}

/** The parameters of `manifest` with the element's option values (or the defaults), by key. */
export function paramValues(
  manifest: Readonly<StylePackManifest>,
  options: OptionValues,
  theme: Readonly<ComponentTheme>,
): Map<string, Value> {
  const assets = new Set(Object.keys(manifest.assets ?? {}));
  const values = new Map<string, Value>();
  for (const param of manifest.params ?? []) {
    values.set(param.key, paramValue(param, options[param.key], theme, assets));
  }
  return values;
}
