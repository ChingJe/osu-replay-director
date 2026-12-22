import { REFERENCE_FRAMES } from '@ord/core';
import type { LayoutRect } from '@ord/core';

/** How far something reaches in from each edge of the vertical reference frame, reference pixels. */
interface Edges {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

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
} as const satisfies Record<string, Edges>;

/** The platform whose covered areas the monitor shows over a vertical video. */
export type PlatformAreas = 'off' | keyof typeof COVERED | 'all';

export const PLATFORM_AREAS: readonly { readonly value: PlatformAreas; readonly label: string }[] =
  [
    { value: 'off', label: 'Off' },
    { value: 'shorts', label: 'YouTube Shorts' },
    { value: 'tiktok', label: 'TikTok' },
    { value: 'reels', label: 'Reels' },
    { value: 'all', label: 'All platforms' },
  ];

function coveredBy(platforms: Exclude<PlatformAreas, 'off'>): Edges {
  if (platforms !== 'all') return COVERED[platforms];
  const most = (edge: keyof Edges): number =>
    Math.max(...Object.values(COVERED).map((edges) => edges[edge]));
  return { top: most('top'), bottom: most('bottom'), left: most('left'), right: most('right') };
}

/** The part of the vertical reference frame that `platforms` leave free. */
export function freeRect(platforms: Exclude<PlatformAreas, 'off'>): LayoutRect {
  const { width, height } = REFERENCE_FRAMES.vertical;
  const { top, bottom, left, right } = coveredBy(platforms);
  return { x: left, y: top, width: width - left - right, height: height - top - bottom };
}

/** The parts of the vertical reference frame that `platforms` cover, none over another. */
export function coveredRects(platforms: Exclude<PlatformAreas, 'off'>): LayoutRect[] {
  const { width, height } = REFERENCE_FRAMES.vertical;
  const free = freeRect(platforms);
  const right = free.x + free.width;
  const bottom = free.y + free.height;
  return [
    { x: 0, y: 0, width, height: free.y },
    { x: 0, y: bottom, width, height: height - bottom },
    { x: 0, y: free.y, width: free.x, height: free.height },
    { x: right, y: free.y, width: width - right, height: free.height },
  ].filter((rect) => rect.width > 0 && rect.height > 0);
}
