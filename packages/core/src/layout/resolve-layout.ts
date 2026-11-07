/**
 * A stored layout made drawable: every element's style one the registry has (an unknown style
 * falls back to its type's default) and its options complete and valid. What changed is
 * reported per element, so that applying a layout preset made by another version can tell the user.
 */

import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionIssue } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { PlacedElement, VideoLayout } from './layout.ts';

/**
 * What resolving changed of one element: its style (`style`), option values not used
 * (`options`), and whether it was left out because its type has no style yet (`dropped`).
 */
export interface ElementWarning {
  elementId: string;
  style: StyleWarning | null;
  options: OptionIssue[];
  dropped: boolean;
}

/**
 * `layout` with each element's style resolved (see `resolveStyle`) and its options completed
 * (see `resolveOptions`; the options of a style that fell back start from its defaults, since
 * another style's values mean nothing to it). An element whose type has no style yet is left
 * out. The result passes `checkVideoLayout` with the registry.
 */
export function resolveLayout(
  layout: VideoLayout,
  registry: StyleRegistry,
): { layout: VideoLayout; warnings: ElementWarning[] } {
  const elements: PlacedElement[] = [];
  const warnings: ElementWarning[] = [];
  for (const element of layout.elements) {
    const { style, warning } = resolveStyle(registry, element.type, element.styleId);
    if (style === null) {
      warnings.push({ elementId: element.id, style: warning, options: [], dropped: true });
      continue;
    }
    const resolved = resolveOptions(style.options, warning === null ? element.options : {});
    if (warning !== null || resolved.issues.length > 0) {
      warnings.push({
        elementId: element.id,
        style: warning,
        options: resolved.issues,
        dropped: false,
      });
    }
    elements.push({ ...element, styleId: style.id, options: resolved.values });
  }
  return { layout: { elements }, warnings };
}
