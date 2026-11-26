/**
 * What a thumbnail says of how the play went, in the words of the video scene it summarises: the
 * result (a full combo, the misses, or only slider breaks), the label of the combo, the plain
 * words of the default caption and the caption's `{…}` accent parts. Everything here is a pure
 * function of numbers and texts, so that a value the user typed in the Data tab drives it the
 * same way the play's own value does.
 */

/** How the play ended, for the big text in the corner of a thumbnail. */
export type ResultKind = 'fc' | 'miss' | 'sb';

export interface ThumbnailResult {
  kind: ResultKind;
  /** The main line: `FC`, `3x` (misses) or `2xSB` (slider breaks, when there is no miss). */
  text: string;
  /** The second line: the slider breaks (`2xSB`) of a play that also has misses. */
  sub: string | null;
}

/**
 * The result of a play with `misses` missed objects and `sliderBreaks` slider breaks; null when
 * the data tells neither, and for a failed play that has no miss and no slider break. A miss
 * counts first, and a play that has both says its slider breaks on a second line. Slider breaks
 * are the combo breaks that no missed object caused.
 */
export function resultOf(
  misses: number | null,
  sliderBreaks: number | null,
  failed = false,
): ThumbnailResult | null {
  const breaks = sliderBreaks ?? 0;
  if (misses === null && breaks === 0) return null;
  if (misses !== null && misses > 0) {
    return { kind: 'miss', text: `${misses}x`, sub: breaks > 0 ? `${breaks}xSB` : null };
  }
  if (breaks > 0) return { kind: 'sb', text: `${breaks}xSB`, sub: null };
  // A failed play is never a full combo: it has no result to write.
  return failed ? null : { kind: 'fc', text: 'FC', sub: null };
}

/** A whole number with a comma between the thousands: `9,288`. */
function withThousands(count: number): string {
  return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** A combo as the label's two numbers write it: `2.4K` from a thousand on, else as it is. */
export function shortCombo(count: number): string {
  return count >= 1000 ? `${(Math.round(count / 100) / 10).toFixed(1)}K` : String(count);
}

/**
 * The number written in `value`: `842`, `1,234`, `#12`, `3 misses`, or `1.2K` for 1200; null when
 * there is none. A K is a thousand only right after the number (`1.2K`) or alone after it
 * (`1.2 K`), so `12 keys` reads as 12.
 */
export function countOf(value: string | undefined): number | null {
  if (value === undefined) return null;
  const match = /(\d[\d,]*(?:\.\d+)?)(?:([kK])(?![A-Za-z0-9])|\s+([kK])\s*$)?/.exec(value);
  if (match === null) return null;
  const number = Number(match[1]!.replace(/,/g, ''));
  return Math.round(match[2] === undefined && match[3] === undefined ? number : number * 1000);
}

/**
 * The label on the left of the thumbnail's middle line. A full combo writes its combo as it is
 * (`9,288x`); a play that broke writes how far it got (`2.4K / 9.3K`, `842 / 950`). Null when the
 * highest combo is not known.
 */
export function comboLabel(
  result: ThumbnailResult | null,
  combo: string | undefined,
  maxCombo: string | undefined,
): string | null {
  const reached = countOf(combo);
  if (reached === null) return null;
  const possible = countOf(maxCombo);
  if (result === null || result.kind === 'fc' || possible === null) {
    return `${withThousands(reached)}x`;
  }
  return `${shortCombo(reached)} / ${shortCombo(possible)}`;
}

/** `1st`, `2nd`, `3rd`, `4th`, `11th`, `21st`. */
export function ordinal(place: number): string {
  const lastTwo = place % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${place}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[place % 10] ?? 'th';
  return `${place}${suffix}`;
}

/**
 * The caption a thumbnail starts with: the place on the leaderboard, the mods in the accent
 * (`{HDDT}`) and the result, each left out when the data lacks it (`2nd {FL} FC`, `{HDDT} 3x`);
 * empty when it has none of them.
 */
export function defaultCaption(
  rank: number | null,
  mods: readonly string[],
  result: ThumbnailResult | null,
): string {
  return [
    rank === null ? '' : ordinal(rank),
    mods.length === 0 ? '' : `{${mods.join('')}}`,
    result?.text ?? '',
  ]
    .filter((part) => part !== '')
    .join(' ');
}

/** One run of a caption: its words, and whether they are in the accent colour. */
export interface CaptionPart {
  text: string;
  accent: boolean;
  /** Whether a space came before it (a row of texts does not keep one at its ends). */
  space: boolean;
}

/**
 * The caption cut into its runs: the words inside `{…}` are accent, the rest are plain, and the
 * braces themselves are not drawn. A brace that has no partner stays in the text as typed.
 * Spaces at the ends of a run are dropped and told by `space` on the run after them.
 */
export function captionParts(caption: string): CaptionPart[] {
  const parts: CaptionPart[] = [];
  let space = false;
  const add = (text: string, accent: boolean): void => {
    const trimmed = text.trim();
    if (trimmed === '') {
      space = space || text !== '';
      return;
    }
    parts.push({
      text: trimmed,
      accent,
      space: (space || /^\s/.test(text)) && parts.length > 0,
    });
    space = /\s$/.test(text);
  };
  let from = 0;
  for (const group of caption.matchAll(/\{([^{}]*)\}/g)) {
    add(caption.slice(from, group.index), false);
    add(group[1]!, true);
    from = group.index + group[0].length;
  }
  add(caption.slice(from), false);
  return parts;
}
