/**
 * The items of the lists of mods (`play.modList`, `play.modBadges`, `online.topPlays.mods`,
 * `leaderboard.rowMods`): each has the mod's `acronym` and, when the clip chose a skin that has an
 * icon for it, the `icon` and its shape. What the skin has is the renderer's to say (`ModIconLookup`);
 * with no skin, or no icon for the mod, an item has no icon.
 */

import type { ImageRef, Item } from './values.ts';

/** The icon of one mod: the picture, and its width over its height (trimmed, at most 2.1). */
export interface ModIcon {
  readonly image: ImageRef;
  readonly aspect: number;
}

/** The icon the clip's skin has for a mod; null for a mod it has none for. */
export type ModIconLookup = (acronym: string) => ModIcon | null;

/** The picture of the icon skin `skinId` has for `acronym`. */
export function modIconRef(skinId: string, acronym: string): ImageRef {
  return { kind: 'image', source: 'modIcon', id: `${acronym}|${skinId}` };
}

/** The mod and the skin an icon picture is of (the inverse of {@link modIconRef}); null for any other id. */
export function parseModIconId(id: string): { acronym: string; skinId: string } | null {
  const at = id.indexOf('|');
  return at <= 0 ? null : { acronym: id.slice(0, at), skinId: id.slice(at + 1) };
}

/**
 * `icons` without the icons of the mods in `acronyms`: a mod set to a rate of its own (`DT(1.3x)`)
 * has no icon in a list that writes only its acronym, as in the list that writes the rate.
 */
export function withoutIconsFor(
  icons: ModIconLookup | null | undefined,
  acronyms: readonly string[],
): ModIconLookup | null {
  if (icons == null) return null;
  return acronyms.length === 0
    ? icons
    : (acronym) => (acronyms.includes(acronym) ? null : icons(acronym));
}

/**
 * The item of the mod `acronym`: with its icon when `icons` has one. An item without an icon has
 * no `icon` and no `icon.aspect` at all, which a style reads as no value.
 */
export function modItem(acronym: string, icons: ModIconLookup | null | undefined): Item {
  const icon = icons?.(acronym) ?? null;
  return icon === null ? { acronym } : { acronym, icon: icon.image, 'icon.aspect': icon.aspect };
}
