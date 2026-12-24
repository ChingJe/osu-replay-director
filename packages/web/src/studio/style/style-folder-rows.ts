/**
 * The rows a Style section shows under its picker while the style in use is a version of a
 * folder the person is watching: the folder's name, the version shown with `‹` and `›`, `Use this
 * version` (when an earlier one is shown, or the folder has a problem), what is wrong with the
 * folder, `Save as…`, `Install…` and `Stop watching`. Everything is the state the main process
 * sends and what the project does with it (see `project/style-links.ts`); the rows only ask.
 */

import type { StyleFolderState } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { LaterEdit, mayApply } from '../../project/later-edit.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { button } from '../panel/parts.ts';
import { announceFolder, guardedButton, keepFocus } from './style-folder-attention.ts';
import { installedFolder } from './installed-folder.ts';
import { installFromToken } from './style-packs.ts';

/** The number of the version before or after the one shown in the list the page has; null at an end. */
export function neighbour(state: StyleFolderState, step: -1 | 1): number | null {
  const at = state.versions.findIndex((version) => version.number === state.shown);
  return state.versions[at + step]?.number ?? null;
}

/** `Version 12 of 20`: the version shown and the newest. */
export function versionText(state: StyleFolderState): string {
  return `Version ${state.shown} of ${state.versions.at(-1)?.number ?? state.shown}`;
}

/** Whether the folder's state calls for `Use this version`: an earlier one is shown, or the folder is wrong. */
export function canUse(state: StyleFolderState): boolean {
  return state.shown !== state.versions.at(-1)?.number || state.problems.length > 0;
}

/** Runs `run`, telling the person what failed (a folder that is gone, a file that cannot be written). */
export async function attempt(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}

/** The arrow button of the version row. */
export function arrow(
  direction: 'previous' | 'next',
  to: number | null,
  show: (number: number) => void,
): HTMLButtonElement {
  const node = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': direction === 'previous' ? 'Previous version' : 'Next version',
      'data-studio': `folder-${direction}`,
    },
  });
  node.append(icon(direction === 'previous' ? 'chevron-left' : 'chevron-right', 'sm'));
  node.disabled = to === null;
  node.addEventListener('click', () => {
    if (to !== null) show(to);
  });
  return node;
}

/** What is told when the folder was saved to again while the person confirmed: nothing was written. */
export const CHANGED_AGAIN = 'The folder changed again, so nothing was written. Try again.';

/**
 * `Use this version`: writes the version shown back into the folder, asking before it replaces
 * changes that are in no version. What is written when the person confirmed is the version shown
 * then; if the folder changed again meanwhile, that is said and nothing is written.
 */
export function useVersionOf(links: StyleLinks, folder: StyleFolderState): () => Promise<void> {
  return () =>
    attempt(async () => {
      const first = await links.useVersion(folder.link, folder.shown, false);
      if (first === 'done') return;
      if (first === 'notWritten') {
        showToast('The folder is not watched any more, so nothing was written.', 'error');
        return;
      }
      const confirmed = await confirmDialog({
        title: 'Use this version',
        name: 'style-folder-replace',
        body: [
          el('p', {
            text: 'The folder has changes that are in no version. Replace them?',
          }),
        ],
        confirmLabel: 'Replace',
      });
      if (!confirmed) return;
      const shown =
        links.states().find((known) => known.link === folder.link)?.shown ?? folder.shown;
      const second = await links.useVersion(folder.link, shown, true);
      if (second === 'notWritten') {
        showToast('The folder is not watched any more, so nothing was written.', 'error');
      } else if (second === 'unsaved') showToast(CHANGED_AGAIN, 'error');
    });
}

/** The lines that tell what is wrong with `folder`, one row each (what is not shown is counted). */
export function problemRows(folder: StyleFolderState, more: readonly string[] = []): HTMLElement {
  const line = (text: string): HTMLElement =>
    el('div', { class: 'studio-problem' }, [el('span', { text })]);
  const lines = folder.problems.map(line);
  if (folder.omitted > 0) lines.push(line(`and ${folder.omitted} more`));
  lines.push(...more.map(line));
  return el(
    'div',
    { class: 'studio-folder__problems', attrs: { 'data-studio': 'folder-problems' } },
    lines,
  );
}

/** The rows of the link `folder`, for the Style section of the project `state`. */
export function folderRows(
  links: StyleLinks,
  state: StudioState,
  folder: StyleFolderState,
): HTMLElement[] {
  const show = (number: number): void => void attempt(() => links.show(folder.link, number));
  const useVersion = useVersionOf(links, folder);
  const versionRow = el('div', { class: 'studio-folder__version' }, [
    arrow('previous', neighbour(folder, -1), show),
    el('span', {
      class: 'studio-folder__number',
      text: versionText(folder),
      attrs: { 'data-studio': 'folder-version' },
    }),
    arrow('next', neighbour(folder, 1), show),
    ...(canUse(folder)
      ? [guardedButton(folder.link, 'Use this version', 'folder-use', useVersion)]
      : []),
  ]);
  // What is wrong is told by the one place that announces the folder, once (see `announceFolder`).
  const errors = problemRows(folder);
  const saveAs = button(
    'Save as…',
    'folder-save-as',
    () =>
      void attempt(async () => {
        const name = await call('styleFolders.saveAs', { link: folder.link });
        if (name !== null) showToast(`Saved ${name}`);
      }),
  );
  const install = guardedButton(folder.link, 'Install…', 'folder-install', () =>
    attempt(async () => {
      const work = new LaterEdit(state);
      const token = await call('styleFolders.offer', { link: folder.link });
      await installFromToken(token, (pack) =>
        attempt(async () => {
          if (!(await mayApply(work, pack.manifest.name, showToast, 'installed'))) return;
          await installedFolder(links, state, folder, pack);
        }),
      );
    }),
  );
  const stop = guardedButton(folder.link, 'Stop watching', 'folder-stop', () =>
    attempt(() => links.stop(folder.link)),
  );
  const group = el(
    'div',
    {
      class: 'studio-folder',
      attrs: {
        'data-studio': 'style-folder',
        'data-link': folder.link,
        role: 'group',
        'aria-label': folder.name,
      },
    },
    [
      el('div', {
        class: 'studio-folder__name',
        text: folder.name,
        attrs: { title: folder.name },
      }),
      versionRow,
      errors,
      el('div', { class: 'studio-actions' }, [saveAs, install, stop]),
    ],
  );
  announceFolder(folder.link, folder.name, versionText(folder), [
    ...folder.problems,
    ...(folder.omitted > 0 ? [`and ${folder.omitted} more`] : []),
  ]);
  keepFocus(folder.link, group);
  return [group];
}
