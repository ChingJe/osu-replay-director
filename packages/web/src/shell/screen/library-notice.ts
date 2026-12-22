/**
 * The notice that the default library is open instead of the one the user chose (its drive is not
 * connected, say). It stays for as long as that is so, with a way to try again and one to the
 * library's location in the settings.
 */

import type { LibraryProblem } from '@ord/core';
import { el } from '../../dom.ts';
import { IpcCallError, call } from '../../ipc.ts';
import { libraryProblemWords } from '../../library/library-problem.ts';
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

export function libraryNotice(problem: LibraryProblem): HTMLElement {
  const words = libraryProblemWords(problem);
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
    el('div', { class: 'library-notice__text' }, [
      el('p', {}, [
        el('b', { text: `${words.lead} ` }),
        el('span', { class: 'mono', text: words.path, attrs: { 'data-field': 'problem-path' } }),
      ]),
      el('p', { text: words.advice }),
    ]),
    ...(words.retry ? [retry] : []),
    actionButton('Library location…', 'library-location', () => openSettings('library')),
  ]);
  notice.classList.add('library-notice');
  notice.setAttribute('role', 'status');
  notice.setAttribute('data-library-problem', problem.kind);
  return notice;
}
