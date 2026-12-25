import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { CoveredArea, CoveredSides } from './covered-sides.ts';

/** Measured on screenshots of phones, rounded up: the platforms publish numbers for ads only. */
export const COVERED_BY_PLATFORM = {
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

const EACH = Object.values(COVERED_BY_PLATFORM);
const most = (edge: keyof CoveredSides): number => Math.max(...EACH.map((area) => area[edge]));

export const COVERED_BY_ANY = Object.freeze({
  top: most('top'),
  bottom: most('bottom'),
  left: most('left'),
  right: most('right'),
  buttons: {
    left: Math.min(...EACH.map(({ buttons }) => buttons.left)),
    top: Math.min(...EACH.map(({ buttons }) => buttons.top)),
    bottom: Math.max(...EACH.map(({ buttons }) => buttons.bottom)),
  },
}) satisfies CoveredArea;
