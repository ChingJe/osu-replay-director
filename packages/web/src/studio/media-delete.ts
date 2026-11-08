/**
 * Deleting a file from the library, from the Media tab. The dialog tells which other projects and
 * layout presets name the file (they do not break: they show "Media offline" where it was used),
 * and offers to take it out of this project too. The file then waits a few seconds as missing
 * while the toast's Undo can still take the deletion back, and goes to the system's trash (see
 * `trash-queue.ts`).
 */

import type { AssetRef, AssetUsage } from '@ord/core';
import { knownAssets } from '../assets/asset-catalogue.ts';
import { GRACE_MS, startTrash, takeBack } from '../assets/trash-queue.ts';
import { el } from '../dom.ts';
import { IpcCallError, call } from '../ipc.ts';
import { formatBytes } from '../messages.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { commitRemoval, projectWithout } from './media-remove.ts';
import { useText } from './media-rows.ts';
import type { StudioState } from './studio-state.ts';

/** Most other projects and layout presets the dialog names; the rest are counted. */
const MAX_LISTED = 8;

/** What the dialog needs to know of the project it is opened from. */
export interface DeleteHost {
  readonly state: StudioState;
  /** The id of the project the studio has open; null while it is a draft with no file. */
  projectId(): string | null;
}

/** The others that name the file: the projects but this one, the layout presets, the queued jobs. */
interface Others {
  readonly projects: AssetUsage['projects'];
  readonly layoutPresets: AssetUsage['layoutPresets'];
  readonly queuedJobs: number;
  /** Files that could not be read as a project or layout preset (or the settings) that name it. */
  readonly unlisted: number;
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** "2 other projects and 1 layout preset"; empty for none. */
function othersText(others: Others): string {
  const parts = [
    others.projects.length > 0 ? plural(others.projects.length, 'other project') : null,
    others.layoutPresets.length > 0 ? plural(others.layoutPresets.length, 'layout preset') : null,
  ].filter((part) => part !== null);
  return parts.join(' and ');
}

/** The names of what uses the file, at most {@link MAX_LISTED} of them, then how many more. */
function usersList(others: Others): HTMLElement {
  const rows = [
    ...others.projects.map((project) => ({
      name: project.name,
      what: `project · ${project.title}`,
    })),
    ...others.layoutPresets.map((preset) => ({ name: preset.name, what: 'layout preset' })),
  ];
  const list = el('ul', { class: 'studio-removal', attrs: { 'data-users': '' } });
  for (const row of rows.slice(0, MAX_LISTED)) {
    list.append(el('li', {}, [el('b', { text: row.name }), el('span', { text: row.what })]));
  }
  if (rows.length > MAX_LISTED) {
    list.append(el('li', {}, [el('span', { text: `and ${rows.length - MAX_LISTED} more` })]));
  }
  return list;
}

interface DeleteChoice {
  /** Whether the file is taken out of this project too. */
  readonly alsoRemove: boolean;
}

/** Asks whether to delete `asset`; resolves to the choice, or null when the user backed out. */
function askDelete(
  asset: AssetRef,
  others: Others,
  here: { uses: string; locked: string | null },
): Promise<DeleteChoice | null> {
  return new Promise((resolve) => {
    let choice: DeleteChoice | null = null;
    const dialog = openDialog({
      title: `Delete “${asset.name}” from the library?`,
      name: 'media-delete',
      size: 'md',
      onClose: () => resolve(choice),
    });
    const elsewhere = others.projects.length + others.layoutPresets.length;
    if (elsewhere > 0 || others.unlisted > 0) {
      dialog.body.append(
        el('div', { class: 'studio-callout', attrs: { 'data-callout': 'elsewhere' } }, [
          icon('triangle-alert'),
          el('p', {}, [
            el('b', { text: 'It is also used elsewhere. ' }),
            'Deleting it does not break them: they keep working, and show ',
            el('b', { text: 'Media offline' }),
            ' where the file was used. Replace the file from the panel of a clip, or restore it from the system trash.',
          ]),
        ]),
        usersList(others),
      );
    }
    if (others.unlisted > 0) {
      dialog.body.append(
        el('p', {
          class: 'faint',
          attrs: { 'data-unlisted': '' },
          text: `It is also named in ${plural(others.unlisted, 'file')} that could not be read as a project or layout preset, or in the settings; ${others.unlisted === 1 ? 'it is' : 'they are'} not listed above.`,
        }),
      );
    }
    if (others.queuedJobs > 0) {
      dialog.body.append(
        el('p', {
          class: 'faint',
          attrs: { 'data-queued': '' },
          text: `${plural(others.queuedJobs, 'job')} in the export queue ${others.queuedJobs === 1 ? 'uses' : 'use'} it; the video shows a Media offline card there and the job ends with a warning.`,
        }),
      );
    }
    const size = knownAssets().get(asset.sha256)?.bytes;
    dialog.body.append(
      el('p', {
        text: `The file${size === undefined ? '' : ` (${formatBytes(size)})`} goes to the system’s trash, not deleted for good.`,
      }),
    );
    const box = el('input', { attrs: { type: 'checkbox', 'data-also-remove': '' } });
    if (here.locked !== null) box.disabled = true;
    dialog.body.append(
      el('label', { class: 'studio-check' }, [
        box,
        el('span', { text: `Also remove it from this project (${here.uses})` }),
      ]),
      el('p', {
        class: 'faint',
        text:
          here.locked === null
            ? 'Left unchecked, this project shows Media offline too, like the others.'
            : `${here.locked}: unlock it to remove the file from this project too.`,
      }),
    );
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    const confirm = el('button', {
      class: 'btn btn--danger',
      text: 'Move to trash',
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => {
      choice = { alsoRemove: box.checked };
      dialog.close();
    });
    dialog.footer.append(
      el('span', {
        class: 'studio-media__affects',
        text: elsewhere > 0 ? `Affects ${othersText(others)}` : '',
      }),
      cancel,
      confirm,
    );
    cancel.focus();
  });
}

/** What the user is told when the file has been set aside, and what it does to the others. */
function movedText(asset: AssetRef, others: Others): string {
  const affected = othersText(others);
  return `Moved “${asset.name}” to the trash${affected === '' ? '' : ` · ${affected} show Media offline`}`;
}

/**
 * Deletes `asset` from the library as the dialog says (see the module's notes). Resolves once the
 * deletion has been set going (not when the file is in the trash); never rejects.
 */
export async function deleteFromLibrary(host: DeleteHost, asset: AssetRef): Promise<void> {
  const { state } = host;
  let usage: AssetUsage | undefined;
  try {
    [usage] = await call('assets.usage', { sha256: [asset.sha256] });
  } catch (error) {
    const detail = error instanceof IpcCallError ? ` ${error.message}` : '';
    showToast(`Could not tell where “${asset.name}” is used.${detail}`, 'error');
    return;
  }
  const id = host.projectId();
  const others: Others = {
    projects: (usage?.projects ?? []).filter((project) => project.id !== id),
    layoutPresets: usage?.layoutPresets ?? [],
    queuedJobs: usage?.queuedJobs ?? 0,
    unlisted: usage?.unreadable ?? 0,
  };
  const removal = projectWithout(state.committed, asset.sha256);
  const here = {
    uses: removal.ok
      ? useText({ clips: removal.uses.clips.length, elements: removal.uses.elements.length })
      : 'in use',
    locked: removal.ok ? null : removal.reason,
  };
  const choice = await askDelete(asset, others, here);
  if (choice === null) return;
  if (choice.alsoRemove) {
    const problem = commitRemoval(state, asset);
    if (problem !== null) {
      showToast(problem, 'error');
      return;
    }
  }
  const toast = showToast(movedText(asset, others), 'info', {
    durationMs: GRACE_MS,
    action: {
      label: 'Undo',
      run: () => {
        const late = takeBack(asset.sha256, asset.name);
        if (late !== null) showToast(late, 'warning');
      },
    },
  });
  startTrash(asset.sha256, asset.name, (problem) => {
    toast.dismiss();
    if (problem !== null) showToast(problem, 'error');
  });
}
