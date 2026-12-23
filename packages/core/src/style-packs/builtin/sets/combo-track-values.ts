import type { StyleNode } from '../../types.ts';
import { BREAK_FLASH } from './counters.ts';
import type { TrackBox } from './track-token-types.ts';

/** No miss and no slider break yet: a full combo is still possible. */
export const ALIVE = '(count.miss ?? 0) + (count.sliderBreak ?? 0) == 0';

export const LENGTH_KNOWN = '(beatmap.maxCombo ?? 0) > 0';

export const FC_SHOWN = `var(--fcTag) and ${ALIVE}`;

export const BEST_SHOWN = 'var(--notch) and (combo.max ?? 0) > 0';

export const AT_BEST = '(combo ?? 0) >= (combo.max ?? 0)';

type ComboValue = 'combo' | 'combo.max';

const glide = (value: ComboValue): string => `transition(${value}, 70ms, linear)`;

export function share(value: ComboValue): string {
  return `clamp(${glide(value)} / beatmap.maxCombo, 0, 1)`;
}

export function comboFill(track: TrackBox, colour: string): StyleNode {
  return {
    type: 'rect',
    id: 'fill',
    ...track,
    width: `${share('combo')} * ${track.width}`,
    fill: colour,
    animations: [{ keyframes: 'break-fill', ...BREAK_FLASH }],
  };
}

export interface DrawnTrack {
  readonly nodes: StyleNode[];
  readonly numberMarkColour: string;
  /** What the fill settles back to after a break; null: it does not flash. */
  readonly fillColour: string | null;
  readonly rule?: Partial<StyleNode>;
}
