import type { LibraryProblem } from '@ord/core';
import { el } from '../../dom.ts';
import { IpcCallError, call } from '../../ipc.ts';
import { libraryProblemWords } from '../../library/library-problem.ts';
import { describeError } from '../../messages.ts';
import { settleSaves } from '../../project/save-guard.ts';
import { openSettings } from '../../settings/settings-screen.ts';
import { note } from '../../settings/settings-context.ts';
import { icon } from '../../ui/icons.ts';
import { switchLibrary } from '../../ui/library-use-dialog.ts';
import { showToast } from '../../ui/toast.ts';
import { askUnsaved } from '../projects/unsaved-dialog.ts';

function actionButton(label: string, action: string, run: () => void): HTMLButtonElement {
  const button = el('button', {
    class: 'btn btn--sm',
    text: label,
    attrs: { type: 'button', 'data-action': action },
  });
  button.addEventListener('click', run);
  return button;
}

/** `reread` hears of the folder that is still away: others may be back, so the lists are read again. */
export async function openChosenLibrary(
  reread: (problem: LibraryProblem) => void = () => {},
): Promise<boolean> {
  // Lets the folders be written again that are out of osu! now, before what waits is saved.
  const problem = await call('library.problem', { again: true });
  if (problem?.kind === 'folderAway') {
    await settleSaves();
    reread(problem);
    showToast(`${problem.folder} still leads to a place that is not there.`, 'warning');
    return false;
  }
  return switchLibrary(
    () => call('library.openChosen', {}),
    () =>
      askUnsaved({
        title: 'Open the library with changes not saved?',
        consequence: 'The page loads again, which loses them.',
        stay: 'Cancel',
        goOn: 'Open anyway',
      }),
  );
}

export function libraryNotice(
  problem: LibraryProblem,
  move: () => void,
  reread: (problem: LibraryProblem) => void,
): HTMLElement {
  const words = libraryProblemWords(problem);
  const retry = actionButton('Try again', 'retry-library', () => {
    retry.disabled = true;
    openChosenLibrary(reread).then(
      (opened) => {
        retry.disabled = opened;
      },
      (error: unknown) => {
        retry.disabled = false;
        const missing = error instanceof IpcCallError && error.code === 'NOT_FOUND';
        showToast(
          missing ? 'The library folder is still not there.' : describeError(error),
          missing ? 'warning' : 'error',
        );
      },
    );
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
    problem.kind === 'insideOsu'
      ? actionButton('Move library…', 'move-library', move)
      : actionButton('Library location…', 'library-location', () => openSettings('library')),
  ]);
  notice.classList.add('library-notice');
  notice.setAttribute('role', 'status');
  notice.setAttribute('data-library-problem', problem.kind);
  return notice;
}
