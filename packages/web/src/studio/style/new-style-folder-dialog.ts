/**
 * The dialog that makes a new style folder: choose the style it starts from (the application's
 * and the installed styles of the type, the one in use first), see the clips drawn in it, and
 * `Create folder` asks where to make the folder (a save dialog of the system), writes it and
 * watches it. While the dialog is open the clips are shown in the chosen style as an edit in
 * progress: `Cancel`, Escape and a click outside take that back and leave the project exactly as
 * it was, with no step of the history and nothing saved.
 */

import type { StyleDefinition } from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import { openDialog } from '../../ui/dialog.ts';
import { Select } from '../../ui/select.ts';
import { showToast } from '../../ui/toast.ts';
import { monitorPicture } from './monitor-picture.ts';

/** What the dialog is made from. */
export interface NewStyleFolderInput {
  readonly target: FolderTarget;
  readonly links: StyleLinks;
  /** The styles a folder can start from (those that are style packs), in the order they are offered. */
  readonly starts: readonly StyleDefinition[];
  /** The style the clips have now; the dialog starts from it when it is one of `starts`. */
  readonly current: string | null;
  /** Draws the clips in the new folder's style `draft`, made from the style `from` (see {@link FolderTarget.use}). */
  readonly made: (draft: string, from: string) => Promise<void>;
}

/** Copies the monitor's picture into `canvas` while the dialog is open (the dialog covers the monitor). */
function showPicture(
  canvas: HTMLCanvasElement,
  source: () => HTMLCanvasElement | null,
): () => void {
  let frame = 0;
  const draw = (): void => {
    const from = source();
    const context = canvas.getContext('2d');
    if (from !== null && context !== null && from.width > 0 && from.height > 0) {
      if (canvas.width !== from.width) canvas.width = from.width;
      if (canvas.height !== from.height) canvas.height = from.height;
      context.drawImage(from, 0, 0);
    }
    frame = requestAnimationFrame(draw);
  };
  draw();
  return () => cancelAnimationFrame(frame);
}

/** Opens the dialog; resolves when it has closed. */
export function openNewStyleFolderDialog(input: NewStyleFolderInput): Promise<void> {
  const { target, starts } = input;
  return new Promise((resolve) => {
    let from = starts.find((entry) => entry.id === input.current)?.id ?? starts[0]!.id;
    let busy = false;
    let previewing = true;
    const stopPicture: { run: () => void } = { run: () => {} };
    const dialog = openDialog({
      title: 'New style folder',
      name: 'new-style-folder',
      size: 'lg',
      canClose: () => !busy,
      onClose: () => {
        stopPicture.run();
        // Whatever is shown of a start that was not made into a folder is taken back.
        if (previewing) target.preview(null);
        resolve();
      },
    });
    const picture = el('canvas', {
      class: 'studio-folder-dialog__picture',
      attrs: { 'data-studio': 'folder-picture', 'aria-label': 'The clips in the style chosen' },
    });
    stopPicture.run = showPicture(picture, () => target.picture() ?? monitorPicture());
    const select = new Select({
      label: 'Start from',
      name: 'folder-start',
      options: starts.map((entry) => ({ value: entry.id, label: entry.name })),
      value: from,
      onChange: (value) => {
        from = value;
        target.preview(from);
      },
    });
    target.preview(from);
    const create = el('button', {
      class: 'btn btn--primary',
      text: 'Create folder',
      attrs: { type: 'button', 'data-action': 'create' },
    });
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', dialog.close);
    create.addEventListener('click', () => {
      busy = true;
      create.disabled = true;
      call('styleFolders.create', { from })
        .then(async (answer) => {
          if (answer.status === 'cancelled') return;
          const shown = answer.state.versions.find(
            (version) => version.number === answer.state.shown,
          );
          const draft = shown?.styles[''];
          // The preview is taken back before the step that makes the folder's style the clips'.
          previewing = false;
          target.preview(null);
          input.links.adopt(answer.state);
          if (draft !== undefined) await input.made(draft, from);
          busy = false;
          dialog.close();
        })
        .catch((error: unknown) => showToast(describeError(error), 'error'))
        .finally(() => {
          busy = false;
          create.disabled = false;
        });
    });
    dialog.body.append(
      el('div', { class: 'studio-folder-dialog' }, [
        el('div', { class: 'studio-folder-dialog__start' }, [
          el('span', { class: 'faint', text: 'Start from' }),
          select.element,
        ]),
        picture,
      ]),
    );
    dialog.footer.append(cancel, create);
  });
}
