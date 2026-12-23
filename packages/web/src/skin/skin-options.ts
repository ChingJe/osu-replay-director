/**
 * The skins as the skin menus list them: the player's top bar and the settings' Look section.
 */

import { parseLibraryId } from '@ord/core';
import type { SkinInfo, SkinPresence } from '@ord/core';
import { absentSkin } from './absent-skins.ts';

/** A skin as the skin menus name it: built-in and osu!'s own skins say so. */
export function skinOptionLabel(skin: SkinInfo): string {
  if (skin.builtin) return `${skin.name} (built-in)`;
  const source = parseLibraryId(skin.id)?.source;
  return skin.readOnly && source !== undefined ? `${skin.name} (osu! ${source})` : skin.name;
}

/**
 * The options of a skin menu: every skin, by its label. A selected skin missing from the list (it
 * was removed meanwhile) stays, so that the menu still names it, by where it `stands`.
 */
export function skinOptions(
  skins: readonly SkinInfo[],
  selected: string,
  stands: SkinPresence | null = absentSkin(selected),
): { value: string; label: string }[] {
  const options = skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }));
  if (!skins.some((skin) => skin.id === selected)) {
    const name = stands?.name ?? parseLibraryId(selected)?.id ?? selected;
    const label = stands?.state === 'away' ? `${name} (cannot be read now)` : name;
    options.unshift({ value: selected, label });
  }
  return options;
}
