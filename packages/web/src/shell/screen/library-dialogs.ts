/**
 * The library screen's dialogs: the confirmation before deleting imported items (with "Don't
 * ask again"), moving the library folder (its location, the check of the new folder, the
 * progress of the move; opened from the settings' Library category).
 */

import type { LibraryLocation, OfferedMoveCheck, PickedFolder } from '@ord/core';
import { el } from '../../dom.ts';
import { call, onEvent } from '../../ipc.ts';
import { openDialog } from '../../ui/dialog.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { MOVE_PROBLEM_TEXTS, describeError, moveProgressText } from '../../messages.ts';
import { formatBytes, plural } from '../../text-format.ts';
import { canReset } from '../../library/library-problem.ts';
import { tellLeftBehind } from './left-behind.ts';
import { goesInside } from './move-target.ts';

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
  readonly list?: HTMLElement;
  /** Replaces what is said of the trash, for several items. */
  readonly trashText?: string;
  /** Replaces "Delete" on the button. */
  readonly confirmText?: string;
  /**
   * Whether the dialog offers "Don't ask again" (true by default); a deletion that is always
   * asked about leaves it out.
   */
  readonly offerDontAsk?: boolean;
  /** The user confirmed; `dontAskAgain` when the box was ticked. */
  onConfirm(dontAskAgain: boolean): void;
}

/** Asks before deleting; the items go to the system's trash, which the dialog says. */
export function confirmDelete(options: ConfirmDeleteOptions): void {
  const { body, footer, close } = openDialog({
    title: options.title,
    name: 'confirm-delete',
    size: options.list === undefined ? 'sm' : 'md',
  });
  if (options.list !== undefined) body.append(options.list);
  const box = el('input', { attrs: { type: 'checkbox', 'data-field': 'dont-ask' } });
  body.append(
    ...options.text.map((text) => el('p', { text })),
    el('p', {
      class: 'faint',
      text: options.trashText ?? 'It goes to the system’s trash, where it can be restored.',
    }),
  );
  if (options.offerDontAsk !== false) {
    body.append(el('label', { class: 'check-row' }, [box, 'Don’t ask again']));
  }
  const cancel = button(['Cancel'], 'btn', 'cancel', close);
  const confirm = button(
    [icon('trash-2'), options.confirmText ?? 'Delete'],
    'btn btn--danger',
    'confirm',
    () => {
      close();
      options.onConfirm(box.checked);
    },
  );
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
  /**
   * The move ended: the screen lists the library again. `location` is null when it failed, with
   * what went wrong in `error`.
   */
  onFinished(location: LibraryLocation | null, error?: unknown): void;
  /** A folder already chosen (the settings' Change…): it is checked at once. */
  readonly target?: PickedFolder;
  /** Moves the library back to the default folder at once (the settings' Reset). */
  readonly reset?: boolean;
}

/** The dialog that shows where the library is and moves it to another folder. */
export function openMoveDialog(options: MoveDialogOptions): void {
  let moving = false;
  const stopProgress: (() => void)[] = [];
  const { body, footer, close } = openDialog({
    title: 'Library location',
    name: 'library-location',
    // The move cannot be interrupted.
    canClose: () => !moving,
    onClose: () => {
      for (const stop of stopProgress) stop();
    },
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
      text: 'Only the app’s own library moves (imported beatmaps, skins and replays, your projects, layout presets and media); the osu! folders are not affected, and whatever else is in the folder stays there. Every file is copied and checked before the old ones are removed; if anything fails, everything stays in the old folder.',
    }),
    el('p', {
      class: 'faint',
      text: 'Playback and importing stop while the library moves.',
    }),
  );
  let target: OfferedMoveCheck | null = null;
  /** The folder the user picked; `target.target` may be a new folder inside it (`goesInside`). */
  let picked: string | null = options.target?.path ?? null;
  let location: LibraryLocation | null = null;

  const change = button(['Change…'], 'btn', 'change', () => {
    void call('dialog.pickFolder', { title: 'Choose the new library folder' })
      .then(async (folder) => {
        if (folder === null) return;
        picked = folder.path;
        target = await call('library.checkMove', { folder: folder.token });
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
      const { token } = target;
      void run(() => call('library.move', { token }));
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
      // The server's sentence for IN_USE says what state the move left (`describeError` keeps it).
      showToast(describeError(error), 'error');
      console.error(error);
      options.onFinished(null, error);
    } finally {
      void tellLeftBehind();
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
            : `${plural(location.files, 'file')}, ${formatBytes(location.bytes)}${location.isDefault ? ' · the default folder' : ''}`,
        }),
      );
    }
    if (target === null) {
      check.replaceChildren();
    } else {
      const ok = target.problem === null;
      const free = target.freeBytes === null ? '' : `, ${formatBytes(target.freeBytes)} free there`;
      const inside = picked !== null && goesInside(picked, target.target);
      check.replaceChildren(
        el('div', { class: 'folder-row' }, [
          el('b', { text: 'Move to' }),
          el('code', {
            class: 'mono folder-row__path',
            text: target.target,
            attrs: { 'data-field': 'target', 'data-tip': target.target },
          }),
        ]),
        ...(inside
          ? [
              el('p', {
                class: 'faint',
                text: 'The folder you chose holds other things, so the library goes into a folder of its own inside it.',
                attrs: { 'data-field': 'inside' },
              }),
            ]
          : []),
        el('p', {
          class: ok ? 'move-check__ok' : 'move-check__problem',
          text: ok
            ? `${plural(target.files, 'file')} (${formatBytes(target.bytes)}) will be copied${free}.`
            : [MOVE_PROBLEM_TEXTS[target.problem!], target.place].filter(Boolean).join(' '),
          attrs: { 'data-problem': target.problem ?? '' },
        }),
      );
    }
    const fixed = location?.fixed ?? true;
    change.disabled = moving || fixed;
    const resets = location !== null && canReset(location);
    reset.disabled = moving || !resets;
    reset.hidden = !resets;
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
  if (options.target !== undefined) {
    call('library.checkMove', { folder: options.target.token })
      .then((checked) => {
        target = checked;
        render();
      })
      .catch(report);
  } else if (options.reset) {
    void run(() => call('library.resetLocation', {}));
  }
}
