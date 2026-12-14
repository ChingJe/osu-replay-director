/**
 * The rows a Style section shows under its picker while the style in use is a version of a
 * folder the person is watching: the folder's name, the version shown with `‹` and `›`, `Use this
 * version` (when an earlier one is shown, or the folder has a problem), what is wrong with the
 * folder, `Save as…`, `Install…` and `Stop watching`. Everything is the state the main process
 * sends and what the project does with it (see `project/style-links.ts`); the rows only ask.
 */

import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { swapProjectStyles } from '../../project/style-swap.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { button } from '../panel/parts.ts';
import { announceFolder, keepFocus } from './style-folder-attention.ts';
import { installFromToken } from './style-packs.ts';

/** The number of the version before or after the one shown in the list the page has; null at an end. */
function neighbour(state: StyleFolderState, step: -1 | 1): number | null {
  const at = state.versions.findIndex((version) => version.number === state.shown);
  return state.versions[at + step]?.number ?? null;
}

/** `Version 12 of 20`: the version shown and the newest. */
function versionText(state: StyleFolderState): string {
  return `Version ${state.shown} of ${state.versions.at(-1)?.number ?? state.shown}`;
}

/** Whether the folder's state calls for `Use this version`: an earlier one is shown, or the folder is wrong. */
function canUse(state: StyleFolderState): boolean {
  return state.shown !== state.versions.at(-1)?.number || state.problems.length > 0;
}

/** Runs `run`, telling the person what failed (a folder that is gone, a file that cannot be written). */
async function attempt(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}

/** The arrow button of the version row. */
function arrow(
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

/** What the project does with the folder's style once it is installed: the clips drawn in it take the installed style. */
function installedFor(
  links: StyleLinks,
  state: StudioState,
  folder: StyleFolderState,
): (pack: InstalledStylePack) => void {
  return (pack) => {
    const family = new Set(Object.values(folder.families).flat());
    const to = pack.manifest.id;
    const target = (styleId: string): string | null => (family.has(styleId) ? to : null);
    const next = swapProjectStyles(state.committed, target);
    if (next !== state.committed) {
      state.commit(
        { timeline: next.timeline, scenes: next.scenes, thumbnail: next.thumbnail },
        `Install ${folder.name}`,
      );
    }
    // What was installed is no longer watched: to change it again, the folder is opened again.
    void attempt(() => links.stop(folder.link));
  };
}

/** The rows of the link `folder`, for the Style section of the project `state`. */
export function folderRows(
  links: StyleLinks,
  state: StudioState,
  folder: StyleFolderState,
): HTMLElement[] {
  const show = (number: number): void => void attempt(() => links.show(folder.link, number));
  const useVersion = (): void =>
    void attempt(async () => {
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
      if ((await links.useVersion(folder.link, folder.shown, true)) === 'notWritten') {
        showToast('The folder is not watched any more, so nothing was written.', 'error');
      }
    });
  const versionRow = el('div', { class: 'studio-folder__version' }, [
    arrow('previous', neighbour(folder, -1), show),
    el('span', {
      class: 'studio-folder__number',
      text: versionText(folder),
      attrs: { 'data-studio': 'folder-version' },
    }),
    arrow('next', neighbour(folder, 1), show),
    ...(canUse(folder) ? [button('Use this version', 'folder-use', useVersion)] : []),
  ]);
  // What is wrong is told by the one place that announces the folder, once (see `announceFolder`).
  const line = (text: string): HTMLElement =>
    el('div', { class: 'studio-problem' }, [el('span', { text })]);
  const lines = folder.problems.map(line);
  if (folder.omitted > 0) lines.push(line(`and ${folder.omitted} more`));
  const errors = el(
    'div',
    { class: 'studio-folder__problems', attrs: { 'data-studio': 'folder-problems' } },
    lines,
  );
  const saveAs = button(
    'Save as…',
    'folder-save-as',
    () =>
      void attempt(async () => {
        const name = await call('styleFolders.saveAs', { link: folder.link });
        if (name !== null) showToast(`Saved ${name}`);
      }),
  );
  const install = button(
    'Install…',
    'folder-install',
    () =>
      void attempt(async () => {
        const token = await call('styleFolders.offer', { link: folder.link });
        await installFromToken(token, installedFor(links, state, folder));
      }),
  );
  const stop = button(
    'Stop watching',
    'folder-stop',
    () => void attempt(() => links.stop(folder.link)),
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
