/**
 * The YouTube title and description of a video: two text templates filled in with the same
 * values as its thumbnail (the same source, with the same values typed in), so that the title
 * says what the thumbnail shows. The application never uploads them; the user copies them into
 * YouTube.
 *
 * YouTube counts a title's and a description's length in characters (100 and 5,000 at most) and
 * refuses `<` and `>` in either; the length here is in code points, so that an emoji or a CJK
 * character counts as one, as YouTube counts them.
 */

import { fail, object, text } from '../field-checks.ts';
import { formatTemplate } from '../text-template.ts';
import type { TextValues } from '../text-template.ts';

export interface YoutubeTemplates {
  title: string;
  description: string;
}

/**
 * The templates a project starts with. Each piece that stands on a value that may not be known
 * (the pp of a failed play, the stars before they are computed, the website's page) is an optional
 * section (`{?`…`?}`): it is left out with its unit and its separator when the value is empty,
 * so that no `pp`, `(★)` or `Beatmap:` is left standing alone.
 */
export const DEFAULT_YOUTUBE_TEMPLATES: Readonly<YoutubeTemplates> = Object.freeze({
  title:
    '{?{player} | ?}{?{artist} - {title} [{diff}]?}{? +{mods}?}{? {acc}%?}{? {pp}pp?}{? {status}?}',
  description: [
    '{?{player} plays {artist} - {title} [{diff}]?}{? ({stars}★)?}{? +{mods}?}',
    // Only values every play has: the leaderboard place ({rank}) needs the osu! API. The
    // status says FC, the misses ("2 MISSES") or that the play failed.
    '{?{acc}%?}{? · {pp}pp?}{? · {combo}/{maxcombo}x?}{? · {status}?}',
    '',
    '{?Beatmap: {beatmap_url}\n?}{?Mapped by {mapper}\n?}{?Skin: {skin}\n?}',
    'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
  ].join('\n'),
});

/**
 * The longest templates kept (UTF-16 code units, as every text of the application's data is
 * bounded): room for the tokens of a filled-in text at YouTube's limits.
 */
export const YOUTUBE_TEMPLATE_LIMITS = Object.freeze({ title: 500, description: 10_000 });

/** YouTube's limits on the text filled in, in characters (code points). */
const YOUTUBE_LIMITS = Object.freeze({ title: 100, description: 5000 });

/**
 * Throws `Invalid` when `value` is not a `YoutubeTemplates` within its limits; a title is one
 * line, as YouTube's is.
 */
export function checkYoutubeTemplates(value: unknown, path: string): YoutubeTemplates {
  const fields = object(value, path, ['title', 'description']);
  const title = text(fields.title, `${path}.title`, YOUTUBE_TEMPLATE_LIMITS.title, 0);
  if (/[\r\n]/.test(title)) fail(`${path}.title`, 'a text of one line');
  return {
    title,
    description: text(
      fields.description,
      `${path}.description`,
      YOUTUBE_TEMPLATE_LIMITS.description,
      0,
    ),
  };
}

/** The length of `text` as YouTube counts it: in code points (an emoji is one). */
function codePointLength(text: string): number {
  return [...text].length;
}

/** One of the texts filled in. */
interface YoutubeField {
  text: string;
  /** In code points. */
  length: number;
  /** YouTube's limit for it. */
  limit: number;
  /** Longer than YouTube takes. */
  over: boolean;
  /** `{…}` groups that are no token, left as written. */
  unknownTokens: string[];
}

export interface YoutubeText {
  title: YoutubeField;
  description: YoutubeField;
  /** Either text has `<` or `>`, which YouTube refuses. */
  angleBrackets: boolean;
}

function fill(template: string, values: TextValues, limit: number): YoutubeField {
  const filled = formatTemplate(template, values, { purpose: 'youtube' });
  // YouTube trims what is entered, so the space a left-out section leaves at an end is not counted.
  const text = filled.text.trim();
  const { unknownTokens } = filled;
  const length = codePointLength(text);
  return { text, length, limit, over: length > limit, unknownTokens };
}

/** `templates` filled in with `values` (the thumbnail's), and what YouTube would say of them. */
export function youtubeText(
  templates: Readonly<YoutubeTemplates>,
  values: TextValues,
): YoutubeText {
  const title = fill(templates.title, values, YOUTUBE_LIMITS.title);
  const description = fill(templates.description, values, YOUTUBE_LIMITS.description);
  return { title, description, angleBrackets: /[<>]/.test(title.text + description.text) };
}
