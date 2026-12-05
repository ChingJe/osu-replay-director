/**
 * Whether a style draws the icons of mods, which is what gives its clips a choice of skin for
 * them (`Mod icons`): told from the names its pack reads, as the player values a style shows are.
 */

import { resolveStyle } from './registry.ts';
import type { StyleDefinition, StyleRegistry } from './registry.ts';
import type { StyledType } from './element-types.ts';

/** The names of an item that read the icon of a mod. */
const ICON_NAMES: ReadonlySet<string> = new Set(['item.icon', 'item.icon.aspect']);

/** Whether the pack of `style` reads the icon of a mod anywhere. */
export function readsModIcons(style: Readonly<Pick<StyleDefinition, 'reads'>>): boolean {
  return Object.values(style.reads?.items ?? {}).some((names) =>
    names.some((name) => ICON_NAMES.has(name)),
  );
}

/** Whether a clip of `type` drawn in the style `styleId` (as it is drawn: a missing style is the type's default) draws mod icons. */
export function clipReadsModIcons(
  styles: StyleRegistry,
  clip: Readonly<{ type: StyledType; styleId: string }>,
): boolean {
  const { style } = resolveStyle(styles, clip.type, clip.styleId);
  return style !== null && readsModIcons(style);
}
