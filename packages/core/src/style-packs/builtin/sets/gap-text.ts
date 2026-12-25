/** How a board writes the gap between the play and a neighbour of it. */

export interface GapSpec {
  /** An expression: true where the board is ranked by pp. */
  readonly byPp: string;
  /** Expressions of the gap in pp and in score. */
  readonly pp: string;
  readonly score: string;
  /** Written after a gap in pp, where the unit is part of the text. */
  readonly ppUnit?: string;
  /** A gap in score is written short (`M`, `B`) from here on. */
  readonly shortFrom: number;
  /** The decimals of a gap written in millions, below a hundred million. */
  readonly decimals: number;
}

/**
 * pp with one decimal below 10 and with its thousands from there, a score with its thousands below
 * `shortFrom` and short from there. One expression for each way, the others empty: one for all
 * would be longer than an expression may be.
 */
export function gapText({ byPp, pp, score, ppUnit, shortFrom, decimals }: GapSpec): string {
  const written = `(${pp} < 9.95 ? fixed(${pp}, 1) : thousands(${pp}))`;
  return [
    `{${byPp} ? ${written}${ppUnit === undefined ? '' : ` + '${ppUnit}'`} : ''}`,
    `{${byPp} or ${score} >= ${shortFrom} ? '' : thousands(${score})}`,
    `{${byPp} or ${score} < ${shortFrom} or ${score} >= 999500000 ? '' : fixed(${score} / 1000000, ${score} < 99950000 ? ${decimals} : 0) + 'M'}`,
    `{${byPp} or ${score} < 999500000 ? '' : fixed(${score} / 1000000000, 2) + 'B'}`,
  ].join('');
}
