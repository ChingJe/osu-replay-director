/**
 * The settings' row of the files of the elements the user adds (Library, under Disk usage): how
 * many of them nothing uses any more (no layout preset, project, thumbnail or queued export) and
 * their size, and their removal once the user confirms it.
 */

import { removeUnusedAssets, unusedAssetSize } from '../project/asset-keep.ts';
import { el } from '../dom.ts';
import { formatBytes } from '../messages.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { actionButton } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** `n file` or `n files`. */
function files(n: number): string {
  return `${n} ${n === 1 ? 'file' : 'files'}`;
}

/** Reads again what removing the unused files would free. */
export function refreshUnusedFiles(ctx: SettingsContext): void {
  unusedAssetSize()
    .then((size) => {
      ctx.data.unusedFiles = size;
      ctx.refreshRow('unused-files');
    })
    .catch((error: unknown) => ctx.report(error));
}

/** Asks whether to remove `size`'s files; resolves to the answer. */
function confirmRemoval(size: { files: number; bytes: number }): Promise<boolean> {
  return new Promise((resolve) => {
    let confirmed = false;
    const dialog = openDialog({
      title: 'Remove unused files?',
      name: 'confirm-remove-unused',
      size: 'sm',
      onClose: () => resolve(confirmed),
    });
    dialog.body.append(
      el('p', {
        text: `${files(size.files)} (${formatBytes(size.bytes)}) that no layout preset, project, thumbnail or queued export uses will be deleted from the library.`,
      }),
      el('p', {
        class: 'faint',
        text: 'They cannot be restored. Files added in the last minutes are kept.',
      }),
    );
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', () => dialog.close());
    const remove = el(
      'button',
      {
        class: 'btn btn--danger',
        attrs: { type: 'button', 'data-action': 'confirm' },
      },
      [icon('trash-2'), 'Remove'],
    );
    remove.addEventListener('click', () => {
      confirmed = true;
      dialog.close();
    });
    dialog.footer.append(cancel, remove);
    cancel.focus();
  });
}

async function removeUnused(ctx: SettingsContext): Promise<void> {
  const size = ctx.data.unusedFiles;
  if (size === null || size.files === 0 || !(await confirmRemoval(size))) return;
  try {
    const removed = await removeUnusedAssets();
    showToast(`Removed ${files(removed)}`, 'success');
  } catch (error) {
    ctx.report(error);
  }
  refreshUnusedFiles(ctx);
}

export function unusedFilesControl(ctx: SettingsContext): HTMLElement {
  const size = ctx.data.unusedFiles;
  if (size === null) return el('span', { class: 'spinner' });
  const button = actionButton('Remove unused files…', 'remove-unused-files', () => {
    void removeUnused(ctx);
  });
  button.disabled = size.files === 0;
  return el('div', { class: 'setting-stack' }, [
    el('span', {
      class: 'faint',
      text:
        size.files === 0
          ? 'Every file is in use.'
          : `${files(size.files)} unused · ${formatBytes(size.bytes)}`,
      attrs: { 'data-unused-files': String(size.files) },
    }),
    el('div', { class: 'setting-actions' }, [button]),
  ]);
}
