/**
 * Which tiles of the style picker are shown when its parts are folded: a folded part shows only the
 * style in use. Whether a part is open is in the user's interface settings, not in the project.
 */

/** Where the open or folded state of the picker's parts is kept. */
export interface StyleFolds {
  /** Whether the part `key` is open: the user's choice, else `fallback`. */
  isOpen(key: string, fallback: boolean): boolean;
  setOpen(key: string, open: boolean): void;
}

/**
 * How many tiles fit a row of the picker. A group of installed packs with more tiles than this
 * starts folded (the user can still open it).
 */
export const TILES_PER_ROW = 3;

/** One state for every element and card; the thumbnail's picker is the content of its column. */
export const styleFold = (type: string): { readonly key: string; readonly open: boolean } =>
  type === 'thumbnail'
    ? { key: 'style:thumbnail', open: true }
    : { key: 'inspector.style', open: false };

export const THEME_FOLD_KEY = 'inspector.theme';

/** The key of the "Installed packs" group's state for the element type `type`. */
export const packsFoldKey = (type: string): string => `packs:${type}`;

/** Whether the group of `count` installed packs is open when the user has not chosen. */
export const packsOpenByDefault = (count: number): boolean => count <= TILES_PER_ROW;

export interface PickerView {
  /** The ids of the built-in tiles to show. */
  readonly builtin: readonly string[];
  /** Whether the "Installed packs" heading is shown. */
  readonly packsHeading: boolean;
  /** The ids of the installed packs' tiles to show. */
  readonly packs: readonly string[];
}

/**
 * The tiles to show. Folded, a part leaves only `current` (the style in use) if it is one of
 * its tiles: a folded picker is that one tile, and a folded group is that tile when the style in
 * use is one of its packs.
 */
export function pickerView(
  builtin: readonly string[],
  packs: readonly string[],
  current: string,
  styleOpen: boolean,
  packsOpen: boolean,
): PickerView {
  const inUse = (ids: readonly string[]): readonly string[] =>
    ids.includes(current) ? [current] : [];
  if (!styleOpen) return { builtin: inUse(builtin), packsHeading: false, packs: inUse(packs) };
  return {
    builtin,
    packsHeading: packs.length > 0,
    packs: packsOpen ? packs : inUse(packs),
  };
}
