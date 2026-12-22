import { showToast } from '../../ui/toast.ts';

/**
 * Where what was replaced is: `project` and `timeline` in the version's file, `step` one undo back,
 * `draft` nowhere (the project has no file).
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
