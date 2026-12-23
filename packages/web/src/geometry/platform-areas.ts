import { REFERENCE_FRAMES } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { buttonsInFree, freeArea } from '@ord/core/edit';
import type { CoveredArea, CoveredSides } from '@ord/core/edit';

/** Measured on screenshots of phones, rounded up: the platforms publish numbers for ads only. */
const COVERED = {
  shorts: {
    top: 185,
    bottom: 310,
    left: 55,
    right: 55,
    buttons: { left: 900, top: 940, bottom: 1880 },
  },
  tiktok: {
    top: 220,
    bottom: 290,
    left: 45,
    right: 45,
    buttons: { left: 890, top: 790, bottom: REFERENCE_FRAMES.vertical.height },
  },
  reels: {
    top: 230,
    bottom: 330,
    left: 60,
    right: 60,
    buttons: { left: 880, top: 830, bottom: 1860 },
  },
} as const satisfies Record<string, CoveredArea>;

/** Whose covered areas the monitor shows over a vertical video; `custom`: numbers of the user's own. */
export type PlatformAreas = 'off' | keyof typeof COVERED | 'all' | 'custom';

export const PLATFORM_AREAS: readonly { readonly value: PlatformAreas; readonly label: string }[] =
  [
    { value: 'off', label: 'Off' },
    { value: 'shorts', label: 'YouTube Shorts' },
    { value: 'tiktok', label: 'TikTok' },
    { value: 'reels', label: 'Reels' },
    { value: 'all', label: 'All platforms' },
    { value: 'custom', label: 'Custom' },
  ];

const EACH = Object.values(COVERED);
const most = (edge: keyof CoveredSides): number => Math.max(...EACH.map((area) => area[edge]));

export const COVERED_BY_ANY: CoveredArea = Object.freeze({
  top: most('top'),
  bottom: most('bottom'),
  left: most('left'),
  right: most('right'),
  buttons: {
    left: Math.min(...EACH.map(({ buttons }) => buttons.left)),
    top: Math.min(...EACH.map(({ buttons }) => buttons.top)),
    bottom: Math.max(...EACH.map(({ buttons }) => buttons.bottom)),
  },
});

/** The same object at every call; null: nothing is covered. */
export function coveredAreaOf(
  platforms: PlatformAreas,
  custom: CoveredSides | null = null,
): CoveredArea | null {
  if (platforms === 'custom') return custom;
  if (platforms === 'off') return null;
  return platforms === 'all' ? COVERED_BY_ANY : COVERED[platforms];
}

/** `area` as four numbers, its buttons counted as its right side: nothing it covers is lost. */
export function sidesWithButtons({ buttons, ...sides }: CoveredArea): CoveredSides {
  if (buttons === undefined) return sides;
  return {
    ...sides,
    right: Math.max(sides.right, REFERENCE_FRAMES.vertical.width - buttons.left),
  };
}

/** The most of the numbers of `custom`, reference pixels; the least is 0. */
export const MOST_COVERED: CoveredSides = Object.freeze({
  top: 800,
  bottom: 800,
  left: 400,
  right: 400,
});
export const SIDES = [
  'top',
  'bottom',
  'left',
  'right',
] as const satisfies readonly (keyof CoveredSides)[];

/** Null for what are not four whole numbers within their limits. */
export function storedCustomAreas(value: unknown): CoveredSides | null {
  if (typeof value !== 'object' || value === null) return null;
  const stored = value as Record<string, unknown>;
  const [top, bottom, left, right] = SIDES.map((side) => {
    const number = stored[side];
    const isWhole = typeof number === 'number' && Number.isInteger(number);
    return isWhole && number >= 0 && number <= MOST_COVERED[side] ? number : null;
  }) as [number | null, number | null, number | null, number | null];
  if (top === null || bottom === null || left === null || right === null) return null;
  return { top, bottom, left, right };
}

/** The parts of the vertical reference frame that are covered, none over another. */
export function coveredRects(area: CoveredArea): LayoutRect[] {
  const { width, height } = REFERENCE_FRAMES.vertical;
  const free = freeArea(area);
  const buttons = buttonsInFree(area);
  const right = free.x + free.width;
  const bottom = free.y + free.height;
  return [
    { x: 0, y: 0, width, height: free.y },
    { x: 0, y: bottom, width, height: height - bottom },
    { x: 0, y: free.y, width: free.x, height: free.height },
    { x: right, y: free.y, width: width - right, height: free.height },
    ...(buttons === null ? [] : [buttons]),
  ].filter((rect) => rect.width > 0 && rect.height > 0);
}
