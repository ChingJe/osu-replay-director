/**
 * Where a picture stands on a page and how wide it is shown there, CSS pixels: on a desktop screen
 * and on a phone.
 */
export const SLOTS = {
  doc: { wide: 808, narrow: 358 },
  side: { wide: 364, narrow: 358 },
  'row-2': { wide: 398, narrow: 165 },
  'row-3': { wide: 261, narrow: 165 },
  'row-4': { wide: 193, narrow: 165 },
  home: { wide: 1192, narrow: 358 },
  export: { wide: 520, narrow: 358 },
} as const;

export type Slot = keyof typeof SLOTS;

/** From this width on a picture is too small on a page to read, so a click opens it. */
export const OPENS_AT_WIDTH = 800;

/** The slot of each of `count` pictures side by side. */
export function rowSlot(count: number): Slot {
  if (count < 2) return 'doc';
  return count === 2 ? 'row-2' : count === 3 ? 'row-3' : 'row-4';
}

/** How wide a picture `natural` wide is shown in `slot` on a desktop: never wider than it is. */
export function shownWidth(natural: number, slot: Slot): number {
  return Math.min(natural, SLOTS[slot].wide);
}

/**
 * The widths, in pixels, of the files of a picture `natural` wide in `slot`, taken from an original
 * `full` pixels wide: 1, 1.5 and 2 device pixels on a desktop and 2 on a phone, and for one that
 * opens on a click the original's.
 */
export function widthsFor(natural: number, full: number, slot: Slot): number[] {
  const shown = shownWidth(natural, slot);
  const wanted = [shown, Math.round(shown * 1.5), shown * 2];
  wanted.push(Math.min(natural, SLOTS[slot].narrow) * 2);
  if (natural >= OPENS_AT_WIDTH) wanted.push(full);
  return [...new Set(wanted.map((width) => Math.min(width, full)))].sort((a, b) => a - b);
}

/** The `sizes` attribute of a picture `natural` wide in `slot`. */
export function sizesFor(natural: number, slot: Slot): string {
  const shown = `${shownWidth(natural, slot)}px`;
  const room = slot.startsWith('row-') ? '50vw - 30px' : '100vw - 32px';
  return `(max-width: 767px) min(${shown}, ${room}), ${shown}`;
}
