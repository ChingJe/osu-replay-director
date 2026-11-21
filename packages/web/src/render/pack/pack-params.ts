/**
 * What a style pack's expressions read besides the play: its parameters (the option values of
 * the element, as `var(--key)`) and the component theme (`theme.accent`, `theme.body`, …), both
 * as the runtime's values.
 */

import { colourOfHex, formatTemplate, hasTokens, themeColour } from '@ord/core';
import type {
  ComponentTheme,
  OptionValues,
  StylePackManifest,
  TextPurpose,
  TextValues,
  Value,
} from '@ord/core';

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

/** A template parameter with a token in it, which gets its value as the play goes. */
export interface LiveTemplate {
  readonly key: string;
  readonly template: string;
  readonly purpose: TextPurpose;
}

/**
 * The template parameters of `manifest` that need filling in every frame: those whose value has
 * a `{…}` group. The others come to the same text every frame (`paramValues`).
 */
export function liveTemplates(
  manifest: Readonly<StylePackManifest>,
  options: OptionValues,
): LiveTemplate[] {
  const live: LiveTemplate[] = [];
  for (const param of manifest.params ?? []) {
    if (param.kind !== 'template') continue;
    const template = String(options[param.key] ?? param.default);
    const purpose = param.purpose as TextPurpose;
    if (hasTokens(template, purpose)) live.push({ key: param.key, template, purpose });
  }
  return live;
}

/** Sets the live templates' values in `params`, filled in with the tokens' `values`. */
export function fillTemplates(
  params: Map<string, Value>,
  live: readonly LiveTemplate[],
  values: TextValues,
): void {
  for (const { key, template, purpose } of live) {
    params.set(key, formatTemplate(template, values, { purpose }).text);
  }
}
