import type { StyleNode } from '../../types.ts';
import { BREAK_FLASH } from './counters.ts';

/** No miss and no slider break yet: a full combo is still possible. */
export const ALIVE = '(count.miss ?? 0) + (count.sliderBreak ?? 0) == 0';

export const LENGTH_KNOWN = '(beatmap.maxCombo ?? 0) > 0';

export const FC_SHOWN = `var(--fcTag) and ${ALIVE}`;

export const BEST_SHOWN = 'var(--notch) and (combo.max ?? 0) > 0';

export const AT_BEST = '(combo ?? 0) >= (combo.max ?? 0)';

type ComboValue = 'combo' | 'combo.max';

const glide = (value: ComboValue): string => `transition(${value}, 70ms, linear)`;

/** The share of the full combo that the value is, 0 to 1. */
export function share(value: ComboValue): string {
  return `clamp(${glide(value)} / beatmap.maxCombo, 0, 1)`;
}

export const FILL_FLASH = { animations: [{ keyframes: 'break-fill', ...BREAK_FLASH }] };

export interface DrawnTrack {
  readonly nodes: StyleNode[];
  readonly numberMarkColour: string;
  /** Null: no node of the track uses `FILL_FLASH`. */
  readonly fillColour: string | null;
}
