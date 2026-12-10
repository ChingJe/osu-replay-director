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

/** The words of the status facts that are fixed texts; every place that says one reads them here. */
export const STATUS_TEXT = {
  first: '#1',
  topPlay: 'NEW TOP PLAY',
  fc: 'FC',
  failed: 'FAILED',
} as const;

/** How a play went: a full combo, its misses, or only its slider breaks. */
export type OutcomeKind = 'fc' | 'miss' | 'sb';

/** How a play went, with the counts it is told by. */
export interface PlayOutcome {
  kind: OutcomeKind;
  misses: number;
  /** Combo breaks that no missed object caused (0 where the data does not tell). */
  sliderBreaks: number;
}

/**
 * How a play went: its misses first, else its slider breaks, else a full combo; null where the
 * data tells neither (no miss count and no slider break), and for a failed play that has no miss
 * and no slider break (it is never a full combo). The one place that decides what counts as an FC.
 */
export function playOutcome(
  misses: number | null,
  sliderBreaks: number | null,
  failed = false,
): PlayOutcome | null {
  const breaks = sliderBreaks ?? 0;
  if (misses === null && breaks === 0) return null;
  if (misses !== null && misses > 0) return { kind: 'miss', misses, sliderBreaks: breaks };
  if (breaks > 0) return { kind: 'sb', misses: misses ?? 0, sliderBreaks: breaks };
  return failed ? null : { kind: 'fc', misses: 0, sliderBreaks: 0 };
}

/**
 * How the play went in words: its misses (`2 MISSES`), else its slider breaks (`1 SLIDER BREAK`),
 * else `FC`; null where the data does not tell, and for a failed play that has neither (it is
 * never a full combo).
 */
export function outcomeText(facts: Readonly<StatusFacts>): string | null {
  const outcome = playOutcome(facts.misses, facts.sliderBreaks, facts.failed === true);
  if (outcome === null) return null;
  switch (outcome.kind) {
    case 'miss':
      return missText(outcome.misses);
    case 'sb':
      return sliderBreakText(outcome.sliderBreaks);
    case 'fc':
      return STATUS_TEXT.fc;
  }
}

/**
 * The facts of a play's status, most notable first: `#1` when it is first on the beatmap's
 * leaderboard, `NEW TOP PLAY` when it is among the player's best scores, then the outcome:
 * the misses (`2 MISSES`), else the slider breaks (`1 SLIDER BREAK`), else `FC`; `FAILED` for a
 * play that failed; without what the data does not tell.
 */
export function statusTokens(facts: Readonly<StatusFacts>): string[] {
  const tokens: string[] = [];
  if (facts.rank === 1) tokens.push(STATUS_TEXT.first);
  if (facts.topPlay === true) tokens.push(STATUS_TEXT.topPlay);
  // A failed play says it failed: that is the outcome, whatever it missed before.
  const outcome = facts.failed === true ? STATUS_TEXT.failed : outcomeText(facts);
  if (outcome !== null) tokens.push(outcome);
  return tokens;
}

/** The `{status}` of a play: the last, least notable of its facts (FC or its misses, mostly). */
export function statusToken(facts: Readonly<StatusFacts>): string {
  return statusTokens(facts).at(-1) ?? '';
}

/** The kinds of status a badge is coloured by. */
export type StatusKind = 'first' | 'topPlay' | 'fc' | 'miss';

/** The words that make a status a miss for the badge colours: the misses, the slider breaks, FAILED. */
const MISS_WORDS = new RegExp(`\\b(MISS(ES)?|SLIDER BREAKS?|${STATUS_TEXT.failed})\\b`);

/** The kind of status `text` says, as a badge coloured by its status reads it; null for none. */
export function statusKind(text: string): StatusKind | null {
  if (text === STATUS_TEXT.first) return 'first';
  if (text === STATUS_TEXT.topPlay) return 'topPlay';
  if (text === STATUS_TEXT.fc) return 'fc';
  return MISS_WORDS.test(text) ? 'miss' : null;
}
