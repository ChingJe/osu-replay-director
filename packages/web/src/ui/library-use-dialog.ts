/**
 * Using a library folder that already exists (made on another computer, or kept from an earlier
 * install): the user picks the folder, the main process checks it is a library, and after the
 * user confirms, the application points at it. Nothing is copied, moved or deleted. The page
 * reads its settings once when it starts, so it reloads afterwards.
 */

import type { OfferedUseCheck } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { USE_PROBLEM_TEXTS, describeError } from '../messages.ts';
import { plural } from '../text-format.ts';
import { settleSaves } from '../project/save-guard.ts';
import { holdSaves, saveProblem } from '../save-problems.ts';
import { openDialog } from './dialog.ts';
import { icon } from './icons.ts';
import { showToast } from './toast.ts';

/** What a library folder holds, in words. */
function holdsText(holds: OfferedUseCheck['holds']): string {
  return [
    plural(holds.songs, 'beatmap set', 'beatmap sets'),
    plural(holds.skins, 'skin', 'skins'),
    plural(holds.replays, 'replay', 'replays'),
    plural(holds.projects, 'project', 'projects'),
    plural(holds.layoutPresets, 'layout preset', 'layout presets'),
  ].join(', ');
}

function refuseUnsaved(): Promise<boolean> {
  throw new Error(
    `${saveProblem()?.short ?? 'Changes are not saved.'} Fix that before switching library.`,
  );
}

/**
 * Opens another library with `open` and reloads the page, once what is waiting is written to the
 * library it was made in. What cannot be written is lost if `loseUnsaved` agrees; false when not.
 */
export async function switchLibrary(
  open: () => Promise<unknown>,
  loseUnsaved: () => Promise<boolean> = refuseUnsaved,
): Promise<boolean> {
  if (!(await settleSaves()) && !(await loseUnsaved())) return false;
  // The page writes what waits when it is left, which would put it into the other library.
  const release = holdSaves();
  try {
    await open();
  } catch (error) {
    release();
    throw error;
  }
  window.location.reload();
  return true;
}

function confirmUse(check: OfferedUseCheck, folderPath: string): void {
  const { body, footer, close } = openDialog({
    title: 'Use this library?',
    name: 'use-library',
    size: 'sm',
  });
  body.append(
    el('p', { class: 'mono', text: folderPath, attrs: { 'data-field': 'use-path' } }),
    el('p', { text: `It holds ${holdsText(check.holds)}.` }),
    el('p', {
      class: 'faint',
      text: 'The projects, layout presets, files and portable settings in it are used from now on, with the beatmaps, skins and replays. Nothing is copied, moved or deleted: your current library folder is left as it is, and you can go back to it the same way. The settings of this computer (the encoder, folders, volume) stay.',
    }),
  );
  const cancel = el('button', { class: 'btn', text: 'Cancel', attrs: { type: 'button' } });
  cancel.addEventListener('click', close);
  const use = el(
    'button',
    { class: 'btn btn--primary', attrs: { type: 'button', 'data-action': 'use-library' } },
    [icon('folder-open'), 'Use this library'],
  );
  use.addEventListener('click', () => {
    use.disabled = true;
    switchLibrary(() => call('library.use', { token: check.token })).catch((error: unknown) => {
      use.disabled = false;
      showToast(describeError(error), 'error');
    });
  });
  footer.append(cancel, use);
  cancel.focus();
}

/** Asks for the folder, checks it, and asks to confirm. */
export function openUseLibraryDialog(): void {
  void (async () => {
    const picked = await call('dialog.pickFolder', { title: 'Choose an existing library folder' });
    if (picked === null) return;
    const check = await call('library.checkUse', { folder: picked.token });
    if (check.problem !== null) {
      showToast(USE_PROBLEM_TEXTS[check.problem], 'error');
      return;
    }
    confirmUse(check, check.target);
  })().catch((error: unknown) => showToast(describeError(error), 'error'));
}
