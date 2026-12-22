/**
 * The notice of a library folder that was not there when the application started (a drive that is
 * not connected): the default library is open instead. It stays for as long as that is so, with
 * the folder's path, a way to try again and one to the library's location in the settings.
 */

import { el } from '../../dom.ts';
import { IpcCallError, call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { openSettings } from '../../settings/settings-screen.ts';
import { note } from '../../settings/settings-context.ts';
import { icon } from '../../ui/icons.ts';
import { switchLibrary } from '../../ui/library-use-dialog.ts';
import { showToast } from '../../ui/toast.ts';

function actionButton(label: string, action: string, run: () => void): HTMLButtonElement {
  const button = el('button', {
    class: 'btn btn--sm',
    text: label,
    attrs: { type: 'button', 'data-action': action },
  });
  button.addEventListener('click', run);
  return button;
}

/** The notice for the missing folder `folder`. */
export function missingLibraryNotice(folder: string): HTMLElement {
  const retry = actionButton('Try again', 'retry-library', () => {
    retry.disabled = true;
    switchLibrary(() => call('library.openChosen', {})).catch((error: unknown) => {
      retry.disabled = false;
      const missing = error instanceof IpcCallError && error.code === 'NOT_FOUND';
      showToast(
        missing ? 'The library folder is still not there.' : describeError(error),
        missing ? 'warning' : 'error',
      );
    });
  });
  const notice = note('warning', [
    icon('triangle-alert'),
    el('div', { class: 'library-missing__text' }, [
      el('p', {}, [
        el('b', { text: 'Library folder not found: ' }),
        el('span', { class: 'mono', text: folder, attrs: { 'data-field': 'missing-folder' } }),
      ]),
      el('p', {
        text: 'The default library is open for now, and imports go there. Connect the drive, then try again.',
      }),
    ]),
    retry,
    actionButton('Library location…', 'library-location', () => openSettings('library')),
  ]);
  notice.classList.add('library-missing');
  notice.setAttribute('role', 'status');
  return notice;
}
