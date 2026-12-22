/** What the user is told when the studio made something new in place of what it could not use. */

import { showToast } from '../../ui/toast.ts';

/**
 * What was made new, and where what it stands in for is:
 * - `project`: the whole project; the one that could not be used is in the version's file;
 * - `timeline`: the time line only; likewise in the file;
 * - `draft`: the time line of a play whose project has no file (never edited, or deleted);
 * - `step`: the time line, as part of the step that changed the play (Skip intro, Auto's mods):
 *   the one before is a step back, and in the copy kept of the file, which is written at once.
 */
export type MadeInstead = 'project' | 'timeline' | 'draft' | 'step';

const FILE_STAYS =
  'The saved file stays as it is until you edit, and is then kept with “.damaged” at the end of its name.';

const TEXTS: Readonly<Record<MadeInstead, string>> = {
  project: `The saved project of this play could not be used, so it starts afresh. ${FILE_STAYS}`,
  timeline: `The timeline kept for this video could not be used; a new one was made from the defaults. ${FILE_STAYS}`,
  draft:
    'The timeline kept for this video could not be used; a new one was made from the defaults.',
  step: 'The timeline could not be fitted to the changed play; a new one was made from the defaults. Undo brings yours back.',
};

export function tellMadeInstead(what: MadeInstead): void {
  // Too long for the top bar's slot, and worth being read to the end.
  showToast(TEXTS[what], 'warning', { inPage: true, durationMs: 8000 });
}
