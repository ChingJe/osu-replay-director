import { REFERENCE_FRAMES } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { freeArea } from '@ord/core/edit';
import type { CoveredSides } from '@ord/core/edit';

/**
 * What the buttons and texts of each platform's app cover of an ordinary video. A third party's
 * estimates: the platforms publish numbers for ads only.
 */
const COVERED = {
  // https://adaptlypost.com/en/blog/social-media-safe-zones-2026-complete-guide
  shorts: { top: 120, bottom: 300, left: 0, right: 96 },
  // https://adaptlypost.com/en/blog/social-media-safe-zones-2026-complete-guide
  tiktok: { top: 108, bottom: 320, left: 60, right: 120 },
  // https://adaptlypost.com/en/blog/social-media-safe-zones-2026-complete-guide
  reels: { top: 210, bottom: 310, left: 0, right: 84 },
} as const satisfies Record<string, CoveredSides>;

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

const most = (edge: keyof CoveredSides): number =>
  Math.max(...Object.values(COVERED).map((sides) => sides[edge]));

export const COVERED_BY_ANY: CoveredSides = Object.freeze({
  top: most('top'),
  bottom: most('bottom'),
  left: most('left'),
  right: most('right'),
});

/** The same object at every call; null: nothing is covered. */
export function coveredSidesOf(
  platforms: PlatformAreas,
  custom: CoveredSides | null = null,
): CoveredSides | null {
  if (platforms === 'custom') return custom;
  if (platforms === 'off') return null;
  return platforms === 'all' ? COVERED_BY_ANY : COVERED[platforms];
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

/** The stored numbers of `custom`; null for what are not four whole numbers within their limits. */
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
export function coveredRects(sides: CoveredSides): LayoutRect[] {
  const { width, height } = REFERENCE_FRAMES.vertical;
  const free = freeArea(sides);
  const right = free.x + free.width;
  const bottom = free.y + free.height;
  return [
    { x: 0, y: 0, width, height: free.y },
    { x: 0, y: bottom, width, height: height - bottom },
    { x: 0, y: free.y, width: free.x, height: free.height },
    { x: right, y: free.y, width: width - right, height: free.height },
  ].filter((rect) => rect.width > 0 && rect.height > 0);
}
