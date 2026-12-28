import { plateInk, ppGlide } from '../tokens.ts';
import type { PlateInk } from '../token-types.ts';

export type Side = 'left' | 'right';

export const SIDES: readonly Side[] = ['left', 'right'];

/** The least difference, pp, that counts as a whole one, and the share of the higher pp that does. */
const WHOLE = { least: 30, share: 0.2 } as const;

/**
 * What every look draws a comparison from: the two pp as they are written while they glide
 * (`leftPp`, `rightPp`), and from those whole numbers their difference (`gap`), which side leads
 * (`leader`: `left`, `right`, or `none`) and how much of a whole lead it is, 0 to 1 (`lead`).
 */
export const COMPARE_VARS: Readonly<Record<string, string>> = {
  leftPp: `round(${ppGlide('left.pp')})`,
  rightPp: `round(${ppGlide('right.pp')})`,
  gap: 'abs(var(--leftPp) - var(--rightPp)) ?? 0',
  leader:
    "var(--leftPp) > var(--rightPp) ? 'left' : var(--leftPp) < var(--rightPp) ? 'right' : 'none'",
  lead: `min(1, var(--gap) / max(${WHOLE.least}, ${WHOLE.share} * max(var(--leftPp) ?? 0, var(--rightPp) ?? 0)))`,
};

export const leads = (side: Side): string => `var(--leader) == '${side}'`;

const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');

/** The length of a side's bar: `full` px, and as much as `most` of it less the further behind it is. */
export function barLength(side: Side, full: number, most: number): string {
  return `${full} * (1 - (${leads(other(side))} ? ${most} * var(--lead) : 0))`;
}

/** 0 to 1: how far a shape of a side is lit, which the smallest lead does at once. */
export const lit = (side: Side): string => `(${leads(side)} ? min(1, 8 * var(--lead)) : 0)`;

/** The colour of a writing on a shape that is filled with the accent once `var(--<side>Lit)`. */
export const onLit = (side: Side, ink: PlateInk, colour: string): string =>
  `var(--${side}Lit) > 0.5 ? ${plateInk('theme.accent', ink)} : ${colour}`;

export const ppText = (side: Side): string => {
  const pp = `var(--${side}Pp)`;
  return `{${pp} == null ? '—' : thousands(${pp})}`;
};

export const GAP_TEXT = '+{thousands(var(--gap))}';
