/**
 * What a style pack's expressions read as its parameters (`var(--key)`): the option values of the
 * element, or the defaults, as the runtime's values.
 */

import { formatTemplate } from '../../text-template.ts';
import type { TextPurpose } from '../../text-template.ts';
import type { OptionValues } from '../../styles/option-schema.ts';
import type { ComponentTheme } from '../../theme/theme.ts';
import type { StylePackManifest } from '../types.ts';
import { themeColour } from './theme-values.ts';
import { colourOfHex } from './values.ts';
import type { Value } from './values.ts';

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
      if (text === 'surface') return themeColour(theme.colours.surface, theme.colours.surfaceAlpha);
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
    case 'template':
      // Without values: what a template that has no token to fill in comes to (`{{` is a brace).
      return formatTemplate(String(value), {}, { purpose: param.purpose as TextPurpose }).text;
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
