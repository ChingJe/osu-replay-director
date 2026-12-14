/**
 * The dialog that makes a new style folder: choose the style it starts from (the application's
 * and the installed styles of the type, and the version of a folder the clips are in), see the clips drawn in it, and
 * `Create folder` asks where to make the folder (a save dialog of the system), writes it and
 * watches it. While the dialog is open the clips are shown in the chosen style as an edit in
 * progress: `Cancel`, Escape and a click outside take that back and leave the project exactly as
 * it was, with no step of the history and nothing saved.
 */

import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import type { ProjectMark, StyleLinks } from '../../project/style-links.ts';
import { shownDraft } from '../../project/style-link-states.ts';
import { openDialog } from '../../ui/dialog.ts';
import { Select } from '../../ui/select.ts';
import { showToast } from '../../ui/toast.ts';
import { monitorPicture } from './monitor-picture.ts';

/** A style a folder can start from, as the dialog lists it. */
export interface StartStyle {
  readonly id: string;
  readonly name: string;
}

/** What the dialog is made from. */
export interface NewStyleFolderInput {
  readonly target: FolderTarget;
  readonly links: StyleLinks;
  /** The styles a folder can start from (those that are style packs), in the order they are offered. */
  readonly starts: readonly StartStyle[];
  /** The style the clips have now; the dialog starts from it when it is one of `starts`. */
  readonly current: string | null;
  /**
   * Draws the clips in the new folder's style `draft`, made from the style `from` (see
   * {@link FolderTarget.use}), unless the project was left meanwhile (then the folder's link is
   * stopped and nothing is changed). Throws when it cannot be done.
   */
  readonly made: (draft: string, from: string, mark: ProjectMark) => Promise<void>;
}

/** Copies the monitor's picture into `canvas` while the dialog is open (the dialog covers the monitor). */
export function showPicture(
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
    let closed = false;
    let previewing = true;
    const stopPicture: { run: () => void } = { run: () => {} };
    const dialog = openDialog({
      title: 'New style folder',
      name: 'new-style-folder',
      size: 'lg',
      onClose: () => {
        closed = true;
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
      // The project is the one the dialog was opened in: an answer that comes after it was left
      // (or after the dialog was closed) is not used, and its link is stopped.
      const mark = input.links.here();
      create.disabled = true;
      call('styleFolders.create', { from })
        .then(async (answer) => {
          if (answer.status === 'cancelled') return;
          const link = answer.state.link;
          if (closed || !input.links.isHere(mark)) {
            await input.links.discard(link);
            return;
          }
          const draft = shownDraft(answer.state);
          // The preview is taken back before the step that makes the folder's style the clips'.
          previewing = false;
          target.preview(null);
          input.links.adopt(answer.state);
          try {
            if (draft !== undefined) await input.made(draft, from, mark);
          } catch (error) {
            // As it was before: the clips shown in the style chosen, and no link.
            await input.links.discard(link);
            if (!closed) {
              previewing = true;
              target.preview(from);
            }
            throw error;
          }
          dialog.close();
        })
        .catch((error: unknown) => showToast(describeError(error), 'error'))
        .finally(() => {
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
