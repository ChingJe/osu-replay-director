import type { ScoreLink } from '../api-osu.ts';

/**
 * `[http[s]://][www.]osu.ppy.sh/scores/[osu/]<digits>`, then optionally a `/` and a query or
 * fragment; the host is matched ignoring case, as browsers do.
 */
const SCORE_LINK =
  /^(?:https?:\/\/)?(?:www\.)?osu\.ppy\.sh\/scores\/(osu\/)?([0-9]{1,16})\/?(?:[?#].*)?$/i;

/**
 * The score link in `text` (white space around it ignored; `http`, a missing scheme, `www.` and
 * a trailing `/` or query are accepted), or null when it is none. Pure: nothing is fetched.
 */
export function parseScoreLink(text: string): ScoreLink | null {
  const match = SCORE_LINK.exec(text.trim());
  if (match === null) return null;
  const [, legacy, digits] = match as unknown as [string, string | undefined, string];
  const id = Number(digits);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return { kind: legacy === undefined ? 'score' : 'legacy', id };
}
