/**
 * The YouTube title and description of a video: two text templates filled in with the same
 * values as its thumbnail (the same source, with the same values typed in), so that the title
 * says what the thumbnail shows. The application never uploads them; the user copies them into
 * YouTube.
 */

import { fail, object, text } from '../field-checks.ts';

export interface YoutubeTemplates {
  title: string;
  description: string;
}

/** The templates a project starts with. */
export const DEFAULT_YOUTUBE_TEMPLATES: Readonly<YoutubeTemplates> = Object.freeze({
  title: '{player} | {artist} - {title} [{diff}] +{mods} {acc}% {pp}pp {status}',
  description: [
    '{player} plays {artist} - {title} [{diff}] ({stars}★) +{mods}',
    // Only values every play has: the leaderboard place ({rank}) needs the osu! API.
    '{acc}% · {pp}pp · {combo}/{maxcombo}x · {misses} miss',
    '',
    'Beatmap: {beatmap_url}',
    'Mapped by {mapper}',
    'Skin: {skin}',
    '',
    'Rendered locally with osu-replay-director.',
  ].join('\n'),
});

/**
 * The longest templates kept (UTF-16 code units, as every text of the application's data is
 * bounded): room for the tokens of a filled-in text at YouTube's limits.
 */
export const YOUTUBE_TEMPLATE_LIMITS = Object.freeze({ title: 500, description: 10_000 });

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
