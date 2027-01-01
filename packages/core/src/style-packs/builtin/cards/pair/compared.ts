/** What a results card of two plays compares them by, and the rows of its table. */

import { COMPARE_VARS, SCORED, SIDES } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { TestStore } from '../tests.ts';

/** True once the play on `side` has failed, as its own card tells it. */
export const playFailed = (side: Side): string => `${side}.play.failedAt != null`;

const ANY_FAILED = SIDES.map(playFailed).join(' or ');

export const BOTH_FAILED = SIDES.map(playFailed).join(' and ');

/**
 * Writes the variables of the comparison: that of the elements, of the two results, and of plays
 * that failed. Any difference of the figures as written counts, as both stand there to be read.
 */
export function compareResults(tests: TestStore): void {
  const { gap, lead } = COMPARE_VARS as Record<'gap' | 'lead', string>;
  const [left, right] = SIDES.map((side) => `var(--${side}Figure)`);
  const leader = `${left} == ${right} ? 'none' : ${left} > ${right} ? 'left' : 'right'`;
  for (const side of SIDES) {
    tests.named(`${side}Figure`, `round(${SCORED} ? ${side}.score : ${side}.pp)`);
  }
  tests.named('gap', gap);
  tests.named('known', 'var(--leftFigure) != null and var(--rightFigure) != null');
  tests.named('apart', `var(--known) and not (${ANY_FAILED})`);
  tests.named(
    'leader',
    `${playFailed('left')} ? (${playFailed('right')} ? 'none' : 'right') : ${playFailed('right')} ? 'left' : var(--known) ? (${leader}) : 'none'`,
  );
  tests.named('lead', lead);
}

/** True where the difference is written: both figures are known and neither play failed. */
export const APART = 'var(--apart)';

export const LEVEL = `${APART} and var(--leader) == 'none'`;

/**
 * The difference of the two figures as they are written while they count up by `progress`, `unit`
 * after it where it is of the pp. It is not to be seen before the figures are apart.
 */
export function countedDifference(
  tests: TestStore,
  progress: string,
  unit = '',
): { readonly text: string; readonly opacity: string } {
  const counted = SIDES.map((side) => `round(var(--${side}Figure) * ${progress})`).join(' - ');
  const gap = tests.named('countedGap', `abs(${counted})`);
  const after = unit === '' ? '' : ` + (${SCORED} ? '' : '${unit}')`;
  return {
    text: `{var(--leader) == 'none' ? 'Tie' : '+' + thousands(${gap})${after}}`,
    opacity: `var(--leader) == 'none' or ${gap} > 0 ? 1 : 0`,
  };
}

export const otherSide = (side: Side): Side => (side === 'left' ? 'right' : 'left');

/** A row of the table: what each play has of it, and which of the two is better. */
export interface ComparedRow {
  readonly id: string;
  readonly label: string;
  readonly colour: string;
  /** What is written of a side, an expression. */
  readonly text: (side: Side) => string;
  readonly better: (side: Side) => string;
}

export const LABEL = 'theme.muted';

/** The more, or the less, of `name` is better. */
function row(
  spec: Pick<ComparedRow, 'id' | 'label'> & {
    readonly name: string;
    readonly least?: true;
    readonly colour?: string;
    /** How the value is written, where its own text is not it. */
    readonly written?: (value: string) => string;
  },
): ComparedRow {
  const { name, least, written } = spec;
  const text = (side: Side): string =>
    written === undefined ? `${side}.${name}.text` : written(`${side}.${name}`);
  return {
    id: spec.id,
    label: spec.label,
    colour: spec.colour ?? LABEL,
    text,
    // Two values that are written alike are level, whatever they are beyond that.
    better: (side) =>
      `${side}.${name} ${least === true ? '<' : '>'} ${otherSide(side)}.${name} and ${text('left')} != ${text('right')}`,
  };
}

const COMBO_OF_MAP =
  "Combo{beatmap.maxCombo == null ? '' : ' / ' + thousands(beatmap.maxCombo) + 'x'}";

/** The rows of the table in order: a card with little room takes the first ones. */
export const COMPARED_ROWS: readonly ComparedRow[] = [
  row({ id: 'accuracy', label: 'Accuracy', name: 'play.accuracy' }),
  row({ id: 'combo', label: COMBO_OF_MAP, name: 'play.maxCombo' }),
  row({
    id: 'miss',
    label: 'Miss',
    name: 'play.countMiss',
    least: true,
    colour: 'theme.judgement.miss',
  }),
  row({
    id: 'count100',
    label: '100',
    name: 'play.count100',
    least: true,
    colour: 'theme.judgement.ok',
  }),
  row({
    id: 'count50',
    label: '50',
    name: 'play.count50',
    least: true,
    colour: 'theme.judgement.meh',
  }),
  row({
    id: 'unstable-rate',
    label: 'Unstable rate',
    name: 'play.unstableRate',
    least: true,
    written: (value) => `fixed(${value}, 1)`,
  }),
];
