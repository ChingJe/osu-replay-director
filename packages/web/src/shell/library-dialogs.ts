/**
 * The library screen's dialogs: the confirmation before deleting imported items (with "Don't
 * ask again"), moving the library folder (its location, the check of the new folder, the
 * progress of the move), and the playback options (the skin and 300 judgements).
 */

import type { LibraryLocation, MoveCheck, SkinInfo } from '@ord/core';
import { el } from '../dom.ts';
import { IpcCallError, call, onEvent } from '../library/ipc.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { showToast } from '../ui/toast.ts';
import { MOVE_PROBLEM_TEXTS, describeError, formatBytes, moveProgressText } from './messages.ts';
import { skinLabel } from './library-model.ts';

function button(
  label: (Node | string)[],
  className: string,
  action: string,
  onClick: () => void,
): HTMLButtonElement {
  const element = el(
    'button',
    { class: className, attrs: { type: 'button', 'data-action': action } },
    label,
  );
  element.addEventListener('click', onClick);
  return element;
}

// ---- Deleting ---------------------------------------------------------------------------------

export interface ConfirmDeleteOptions {
  /** "Delete this replay?" */
  readonly title: string;
  /** What will be deleted, and what happens to what refers to it. */
  readonly text: readonly string[];
  /** The user confirmed; `dontAskAgain` when the box was ticked. */
  onConfirm(dontAskAgain: boolean): void;
}

/** Asks before deleting; the items go to the system's trash, which the dialog says. */
export function confirmDelete(options: ConfirmDeleteOptions): void {
  const { body, footer, close } = openDialog({
    title: options.title,
    name: 'confirm-delete',
    size: 'sm',
  });
  const box = el('input', { attrs: { type: 'checkbox', 'data-field': 'dont-ask' } });
  body.append(
    ...options.text.map((text) => el('p', { text })),
    el('p', {
      class: 'faint',
      text: 'It goes to the system’s trash, where it can be restored.',
    }),
    el('label', { class: 'check-row' }, [box, 'Don’t ask again']),
  );
  const cancel = button(['Cancel'], 'btn', 'cancel', close);
  const confirm = button([icon('trash-2'), 'Delete'], 'btn btn--danger', 'confirm', () => {
    close();
    options.onConfirm(box.checked);
  });
  footer.append(cancel, confirm);
  cancel.focus();
}

// ---- Moving the library -------------------------------------------------------------------------

export interface MoveDialogOptions {
  /**
   * Called before the move starts: the screen leaves the player and stops its own reading of
   * library files (the preview, thumbnails, `ord://` loads).
   */
  prepare(): void;
  /** The move ended (successfully or not): the screen lists the library again. */
  onFinished(location: LibraryLocation | null): void;
}

/** The dialog that shows where the library is and moves it to another folder. */
export function openMoveDialog(options: MoveDialogOptions): void {
  let moving = false;
  const stopProgress: (() => void)[] = [];
  const { dialog, body, footer, close } = openDialog({
    title: 'Library location',
    name: 'library-location',
    onClose: () => {
      for (const stop of stopProgress) stop();
    },
  });
  // The move cannot be interrupted: Esc does nothing meanwhile.
  dialog.addEventListener('cancel', (event) => {
    if (moving) event.preventDefault();
  });
  const where = el('div', { class: 'move-where' }, [el('span', { class: 'spinner' })]);
  const check = el('div', { class: 'move-check', attrs: { 'data-field': 'check' } });
  const progress = el('div', { class: 'move-progress', attrs: { hidden: '' } }, [
    el('div', { class: 'progress' }, [el('i')]),
    el('span', { attrs: { 'data-field': 'progress' } }),
  ]);
  body.append(
    where,
    check,
    progress,
    el('p', {
      class: 'faint',
      text: 'Only the app’s own library moves (imported beatmaps, skins and replays); the osu! folders are not affected. Every file is copied and checked before the old ones are removed; if anything fails, everything stays in the old folder.',
    }),
    el('p', {
      class: 'faint',
      text: 'Playback and importing stop while the library moves.',
    }),
  );
  let target: MoveCheck | null = null;
  let location: LibraryLocation | null = null;

  const change = button(['Change…'], 'btn', 'change', () => {
    void call('dialog.pickFolder', { title: 'Choose the new library folder' })
      .then(async (folder) => {
        if (folder === null) return;
        target = await call('library.checkMove', { target: folder });
        render();
      })
      .catch(report);
  });
  const reset = button(['Reset to default'], 'btn btn--ghost', 'reset', () => {
    void run(() => call('library.resetLocation', {}));
  });
  const openFolder = button([icon('folder-open'), 'Open folder'], 'btn btn--ghost', 'open', () => {
    void call('shell.openLibraryFolder', {}).catch(report);
  });
  const move = button(['Move library'], 'btn btn--primary', 'move', () => {
    if (target !== null && target.problem === null) {
      const folder = target.target;
      void run(() => call('library.move', { target: folder }));
    }
  });
  const done = button(['Close'], 'btn', 'close', close);
  footer.append(openFolder, reset, el('span', { class: 'toolbar__spacer' }), done, move);

  function report(error: unknown): void {
    console.error(error);
    showToast(describeError(error), 'error');
  }

  async function run(start: () => Promise<LibraryLocation>): Promise<void> {
    moving = true;
    options.prepare();
    progress.hidden = false;
    render();
    const text = progress.querySelector<HTMLElement>('[data-field="progress"]')!;
    const fill = progress.querySelector<HTMLElement>('.progress > i')!;
    text.textContent = 'Starting…';
    stopProgress.push(
      onEvent(window.ord, 'library.moveProgress', (step) => {
        text.textContent = moveProgressText(step);
        fill.style.width = `${step.total > 0 ? (step.done / step.total) * 100 : 0}%`;
      }),
    );
    try {
      location = await start();
      target = null;
      showToast(`The library is now in ${location.path}.`, 'success');
      options.onFinished(location);
    } catch (error) {
      const locked = error instanceof IpcCallError && error.code === 'IN_USE';
      showToast(
        locked
          ? 'A file of the library is in use, so nothing was moved. Close what uses it and try again.'
          : describeError(error),
        'error',
      );
      console.error(error);
      options.onFinished(null);
    } finally {
      moving = false;
      progress.hidden = true;
      for (const stop of stopProgress.splice(0)) stop();
      render();
    }
  }

  function render(): void {
    if (location !== null) {
      where.replaceChildren(
        el('div', { class: 'folder-row', attrs: { 'data-folder': 'library' } }, [
          el('b', { text: 'Library folder' }),
          el('code', {
            class: 'mono folder-row__path',
            text: location.path,
            attrs: { 'data-field': 'path', 'data-tip': location.path },
          }),
          change,
        ]),
        el('p', {
          class: 'faint',
          text: location.fixed
            ? MOVE_PROBLEM_TEXTS.fixed
            : `${location.files.toLocaleString('en-US')} files, ${formatBytes(location.bytes)}${location.isDefault ? ' · the default folder' : ''}`,
        }),
      );
    }
    if (target === null) {
      check.replaceChildren();
    } else {
      const ok = target.problem === null;
      const free = target.freeBytes === null ? '' : `, ${formatBytes(target.freeBytes)} free there`;
      check.replaceChildren(
        el('div', { class: 'folder-row' }, [
          el('b', { text: 'Move to' }),
          el('code', { class: 'mono folder-row__path', text: target.target }),
        ]),
        el('p', {
          class: ok ? 'move-check__ok' : 'move-check__problem',
          text: ok
            ? `${target.files.toLocaleString('en-US')} files (${formatBytes(target.bytes)}) will be copied${free}.`
            : MOVE_PROBLEM_TEXTS[target.problem!],
          attrs: { 'data-problem': target.problem ?? '' },
        }),
      );
    }
    const fixed = location?.fixed ?? true;
    change.disabled = moving || fixed;
    reset.disabled = moving || fixed || location?.isDefault !== false;
    reset.hidden = location?.isDefault !== false;
    move.disabled = moving || target === null || target.problem !== null;
    openFolder.disabled = moving;
    done.disabled = moving;
  }

  render();
  call('library.location', {})
    .then((next) => {
      location = next;
      render();
    })
    .catch((error: unknown) => {
      where.replaceChildren(el('p', { class: 'move-check__problem', text: describeError(error) }));
    });
}

// ---- Playback options -----------------------------------------------------------------------------

export interface PlaybackOptionsDialog {
  readonly skins: readonly SkinInfo[];
  readonly skinId: string;
  readonly showHit300: boolean;
  onSkin(skinId: string): void;
  onShowHit300(show: boolean): void;
}

/** The skin playbacks are drawn with, and whether 300 judgements show. */
export function openPlaybackOptions(options: PlaybackOptionsDialog): void {
  const skin = new Select<string>({
    label: 'Skin',
    prefix: 'Skin',
    name: 'skin',
    options: options.skins.map((entry) => ({ value: entry.id, label: skinLabel(entry) })),
    value: options.skinId,
    onChange: options.onSkin,
  });
  const { body, footer, close } = openDialog({
    title: 'Playback options',
    name: 'playback-options',
    size: 'sm',
    onClose: () => skin.destroy(),
  });
  body.append(
    el('div', { class: 'option-rows' }, [
      skin.element,
      createSwitch({
        label: 'Show 300s',
        checked: options.showHit300,
        name: 'showHit300',
        onChange: options.onShowHit300,
      }),
    ]),
    el('p', {
      class: 'faint',
      text: 'These apply to replays and Auto alike, and are remembered.',
    }),
  );
  footer.append(button(['Close'], 'btn btn--primary', 'close', close));
}
