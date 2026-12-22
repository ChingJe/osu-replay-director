/** Deleting one or several projects into the trash: the question before, and what is said after. */

import type { ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { IpcCallError, call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { plural } from '../../text-format.ts';
import { openDialog } from '../../ui/dialog.ts';
import { showToast } from '../../ui/toast.ts';
import { confirmDelete } from '../screen/library-dialogs.ts';
import { namesInShort, problemList, projectNames } from './project-names.ts';
import type { ProjectProblem } from './project-names.ts';

export interface DeleteAsking {
  /** Whether to ask before deleting (`LibraryPrefs.confirmDelete`). */
  confirmDelete(): boolean;
  /** "Don't ask again" was ticked. */
  stopConfirming(): void;
  /** Whether the export queue has videos to make. */
  exporting(): boolean;
}

export function askDeleteProjects(
  projects: readonly ProjectSummary[],
  asking: DeleteAsking,
  run: () => void,
): void {
  if (!asking.confirmDelete()) {
    run();
    return;
  }
  const several = projects.length > 1;
  const only = projects[0]!;
  const text = several
    ? []
    : [
        only.meta === null
          ? 'This file, which cannot be read, is removed from the library.'
          : `The version ‘${only.meta.name}’ of ${only.meta.title} is removed from the library; the replay and the media files are not touched.`,
      ];
  if (asking.exporting()) text.push('The videos in the export queue are still made.');
  confirmDelete({
    title: several ? `Delete ${plural(projects.length, 'project')}?` : 'Delete this project?',
    text,
    ...(several
      ? {
          list: projectNames(projects),
          trashText:
            'They go to the system’s trash, where they can be restored. The replays and the media files are not touched.',
          confirmText: `Delete ${plural(projects.length, 'project')}`,
        }
      : {}),
    onConfirm: (dontAskAgain) => {
      if (dontAskAgain) asking.stopConfirming();
      run();
    },
  });
}

export interface Deletion {
  readonly moved: readonly ProjectSummary[];
  /** Deleted elsewhere since the list was read. */
  readonly alreadyGone: readonly ProjectSummary[];
  readonly stayed: readonly ProjectProblem[];
}

/** Deletes them one after the other, whatever happens to the others. */
export async function deleteEach(projects: readonly ProjectSummary[]): Promise<Deletion> {
  const moved: ProjectSummary[] = [];
  const alreadyGone: ProjectSummary[] = [];
  const stayed: ProjectProblem[] = [];
  for (const project of projects) {
    try {
      await call('projects.delete', { id: project.id });
      moved.push(project);
    } catch (error) {
      if (error instanceof IpcCallError && error.code === 'NOT_FOUND') alreadyGone.push(project);
      else stayed.push({ project, why: describeError(error) });
    }
  }
  return { moved, alreadyGone, stayed };
}

const wasOrWere = ({ length }: readonly unknown[]): string => (length === 1 ? 'was' : 'were');

/** `left`: the library is no longer shown, so nothing may open over the screen that is. */
export function tellDeleted({ moved, alreadyGone, stayed }: Deletion, left: boolean): void {
  const gone = [
    moved.length === 0 ? '' : `${namesInShort(moved)} moved to the trash.`,
    alreadyGone.length === 0
      ? ''
      : `${namesInShort(alreadyGone)} ${wasOrWere(alreadyGone)} already deleted.`,
  ]
    .join(' ')
    .trim();
  if (stayed.length === 0) {
    if (!left) showToast(gone, moved.length === 0 ? 'info' : 'success');
    return;
  }
  if (stayed.length === 1 || left) {
    const names = namesInShort(stayed.map(({ project }) => project));
    const reasons = [...new Set(stayed.map(({ why }) => why))].join(' ');
    const text = `${gone} ${names} ${wasOrWere(stayed)} not deleted: ${reasons}`.trim();
    showToast(text, 'error', left ? { inPage: true, onlyInFront: true } : {});
    return;
  }
  const { body, footer, close } = openDialog({
    title: `${plural(stayed.length, 'project')} not deleted`,
    name: 'projects-not-deleted',
  });
  body.append(
    el('p', { text: `${gone} These are still in the library:`.trim() }),
    problemList(stayed),
  );
  const done = el('button', { class: 'btn', text: 'Close', attrs: { type: 'button' } });
  done.addEventListener('click', close);
  footer.append(done);
  done.focus();
}
