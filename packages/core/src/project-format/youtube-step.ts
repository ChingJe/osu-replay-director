/**
 * The upgrade step for the YouTube title and description templates a project or a layout preset
 * keeps: a text that is word for word a default of an earlier version becomes today's default.
 */

import { isPlainObject } from '../field-checks.ts';
import { upgradedYoutubeTemplates } from '../thumbnail/youtube-text.ts';

/** The YouTube templates `value` is, upgraded; anything that is not a pair of texts as it is. */
export function upgradedStoredYoutube(value: unknown): unknown {
  if (!isPlainObject(value) || typeof value.title !== 'string') return value;
  if (typeof value.description !== 'string') return value;
  const upgraded = upgradedYoutubeTemplates({ title: value.title, description: value.description });
  return upgraded.title === value.title && upgraded.description === value.description
    ? value
    : { ...value, ...upgraded };
}
