/** Labels of the library screen, and the choice of skin. Pure. */

import { parseLibraryId } from '@ord/core';
import type { SkinInfo } from '@ord/core';

/** `m:ss` of a length in ms. */
export function formatLength(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * The skin to use: the remembered one while it exists, otherwise the
 * preferred one (the default skin), the first built-in skin, or the first
 * skin. Null when there are no skins.
 */
export function pickSkin(
  skins: readonly SkinInfo[],
  remembered: string | null,
  preferred: string,
): string | null {
  for (const id of [remembered, preferred]) {
    if (id !== null && skins.some((skin) => skin.id === id)) return id;
  }
  return (skins.find((skin) => skin.builtin) ?? skins[0])?.id ?? null;
}

/** A skin's name in the menu: where it comes from, when not imported. */
export function skinLabel(skin: SkinInfo): string {
  if (skin.builtin) return `${skin.name} (built-in)`;
  const source = parseLibraryId(skin.id)?.source;
  return skin.readOnly && source !== undefined ? `${skin.name} (osu! ${source})` : skin.name;
}
