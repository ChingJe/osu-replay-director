/**
 * The status of a play, as the `{status}` token and the status badges say it: `#1` when it is
 * first on the beatmap's leaderboard, `NEW TOP PLAY` when it is among the player's best scores,
 * then how it went (its misses, its slider breaks, `FC`, or `FAILED`). The video's live text, the
 * thumbnail and the style-pack runtime all read it from here.
 */

/** What the status of a play is made of; null where the data does not tell. */
export interface StatusFacts {
  /** Its place on the beatmap's leaderboard. */
  rank: number | null;
  /** Whether it would be among the player's best scores. */
  topPlay: boolean | null;
  misses: number | null;
  /** Combo breaks that no missed object caused; null where the data does not tell. */
  sliderBreaks: number | null;
  /** Whether the play failed: it is then never a full combo. */
  failed?: boolean;
}

/** `n MISS` or `n MISSES`. */
function missText(misses: number): string {
  return `${misses} ${misses === 1 ? 'MISS' : 'MISSES'}`;
}

/** `n SLIDER BREAK` or `n SLIDER BREAKS`. */
function sliderBreakText(breaks: number): string {
  return `${breaks} SLIDER BREAK${breaks === 1 ? '' : 'S'}`;
}

/**
 * How the play went in words: its misses (`2 MISSES`), else its slider breaks (`1 SLIDER BREAK`),
 * else `FC`; null where the data does not tell, and for a failed play that has neither (it is
 * never a full combo).
 */
export function outcomeText(facts: Readonly<StatusFacts>): string | null {
  const breaks = facts.sliderBreaks ?? 0;
  if (facts.misses !== null && facts.misses > 0) return missText(facts.misses);
  if (breaks > 0) return sliderBreakText(breaks);
  if (facts.misses === null || facts.failed === true) return null;
  return 'FC';
}

/**
 * The facts of a play's status, most notable first: `#1` when it is first on the beatmap's
 * leaderboard, `NEW TOP PLAY` when it is among the player's best scores, then the outcome:
 * the misses (`2 MISSES`), else the slider breaks (`1 SLIDER BREAK`), else `FC`; `FAILED` for a
 * play that failed; without what the data does not tell.
 */
export function statusTokens(facts: Readonly<StatusFacts>): string[] {
  const tokens: string[] = [];
  if (facts.rank === 1) tokens.push('#1');
  if (facts.topPlay === true) tokens.push('NEW TOP PLAY');
  // A failed play says it failed: that is the outcome, whatever it missed before.
  const outcome = facts.failed === true ? 'FAILED' : outcomeText(facts);
  if (outcome !== null) tokens.push(outcome);
  return tokens;
}

/** The `{status}` of a play: the last, least notable of its facts (FC or its misses, mostly). */
export function statusToken(facts: Readonly<StatusFacts>): string {
  return statusTokens(facts).at(-1) ?? '';
}

/** The kinds of status a badge is coloured by. */
export type StatusKind = 'first' | 'topPlay' | 'fc' | 'miss';

/** The kind of status `text` says, as a badge coloured by its status reads it; null for none. */
export function statusKind(text: string): StatusKind | null {
  if (text === '#1') return 'first';
  if (text === 'NEW TOP PLAY') return 'topPlay';
  if (text === 'FC') return 'fc';
  return /\b(MISS(ES)?|SLIDER BREAKS?|FAILED)\b/.test(text) ? 'miss' : null;
}
