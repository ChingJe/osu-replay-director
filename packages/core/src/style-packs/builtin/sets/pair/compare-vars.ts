import { COMPARE_KEY } from '../../../../styles/comparison-option.ts';
import type { StyleParam } from '../../../types.ts';
import { plateInk, ppGlide } from '../tokens.ts';
import type { PlateInk } from '../token-types.ts';

export type Side = 'left' | 'right';

export const SIDES: readonly Side[] = ['left', 'right'];

/** What a comparison compares: the clip's own choice, the pp to start with. */
export const COMPARE_PARAM: StyleParam = {
  key: COMPARE_KEY,
  kind: 'enum',
  label: 'Compare',
  help: 'Score is out of a million, as osu!lazer counts it, also for osu!stable replays.',
  default: 'pp',
  choices: [
    { value: 'pp', label: 'PP' },
    { value: 'score', label: 'Score' },
  ],
};

/** True where the comparison is of the scores. */
export const SCORED = "var(--compare) == 'score'";

/** True where it is of the pp, the only figure written with a unit. */
export const PP_ONLY = "var(--compare) != 'score'";

/** `unit` after other words, where the pp is compared. */
export const unitAfter = (unit: string): string => `{${SCORED} ? '' : '${unit}'}`;

/**
 * The least difference that is one (below it the two are level), the least that counts as a whole
 * one, and the share of the higher figure that does.
 */
const PP = { level: 1, least: 30 } as const;
const SCORE = { level: 1000, least: 100_000 } as const;
const WHOLE_SHARE = 0.2;

const either = (key: 'level' | 'least'): string => `(${SCORED} ? ${SCORE[key]} : ${PP[key]})`;

const written = (side: Side): string =>
  `round(${SCORED} ? ${ppGlide(`${side}.score`)} : ${ppGlide(`${side}.pp`)})`;

/**
 * What every look draws a comparison from: the two figures as written while they glide, their
 * difference, the side that leads (`left`, `right` or `none`) and the lead as 0 to 1 of a whole.
 */
export const COMPARE_VARS: Readonly<Record<string, string>> = {
  leftFigure: written('left'),
  rightFigure: written('right'),
  gap: 'abs(var(--leftFigure) - var(--rightFigure)) ?? 0',
  leader: `var(--gap) < ${either('level')} ? 'none' : var(--leftFigure) > var(--rightFigure) ? 'left' : 'right'`,
  lead: `var(--leader) == 'none' ? 0 : min(1, var(--gap) / max(${either('least')}, ${WHOLE_SHARE} * max(var(--leftFigure), var(--rightFigure))))`,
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

export const figureText = (side: Side): string => {
  const figure = `var(--${side}Figure)`;
  return `{${figure} == null ? '—' : thousands(${figure})}`;
};

export const GAP_TEXT = '+{thousands(var(--gap))}';
