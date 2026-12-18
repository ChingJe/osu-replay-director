/**
 * The template parameters of a style pack that are filled in as the play goes (the other
 * parameters are core's `paramValues`).
 */

import { formatTemplate, hasTokens } from '@ord/core';
import type { OptionValues, StylePackManifest, TextPurpose, TextValues, Value } from '@ord/core';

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
