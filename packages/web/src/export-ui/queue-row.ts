/**
 * The row of one export in the queue panel: its title, file name, state and progress, and the
 * buttons its state allows. A row is changed in place, so that a button keeps its focus, and a
 * press that spans an update is a click.
 */

import { hasUnnamedVideo, isFinishedItem, progressShare, withYoutubeFiles } from '@ord/core';
import type { ExportQueueItem, IpcChannel, IpcRequest } from '@ord/core';
import { el, placeChildren } from '../dom.ts';
import { IpcCallError, call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { STATE_LABELS, fileNameParts, itemDetail, loudnessNote } from './queue-model.ts';

export interface QueueRow {
  readonly element: HTMLElement;
  /** Shows `item`, which is number `queuedIndex` (from 0) of the `queuedCount` that wait. */
  show(item: ExportQueueItem, queuedIndex: number, queuedCount: number): void;
}

function actionButton(name: string, label: string, iconName: IconName): HTMLButtonElement {
  const button = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'aria-label': label, 'data-tip': label, 'data-queue-action': name },
  });
  button.append(icon(iconName));
  return button;
}

/** Sends a request to the main process; a failure is logged and shown as a toast. */
export function runOrToast<C extends IpcChannel>(channel: C, request: IpcRequest<C>): void {
  call(channel, request).catch((error: unknown) => {
    console.error(error);
    showToast(describeError(error), 'error');
  });
}

/** Opens the finished video `id` in the system's player. */
async function play(id: string): Promise<void> {
  try {
    await call('export.playFile', { id });
  } catch (error) {
    console.warn('The video was not played:', error);
    const gone = error instanceof IpcCallError && error.code === 'NOT_FOUND';
    showToast(gone ? 'The video file is not there any more.' : describeError(error), 'error');
  }
}

/** Writes `text` into `element`, leaving it alone when it says so already. */
function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** The row of one export, empty until it is shown an item. */
export function createQueueRow(): QueueRow {
  let id = '';
  /** The export's place among those that wait. */
  let place = 0;
  let warned: readonly string[] = [];
  const button = (name: string, label: string, iconName: IconName, action: () => void) => {
    const control = actionButton(name, label, iconName);
    control.addEventListener('click', action);
    return control;
  };
  const up = button('up', 'Move up', 'arrow-up', () =>
    runOrToast('export.move', { id, index: place - 1 }),
  );
  const down = button('down', 'Move down', 'arrow-down', () =>
    runOrToast('export.move', { id, index: place + 1 }),
  );
  const show = button('show', 'Show in folder', 'folder', () =>
    runOrToast('export.showFile', { id }),
  );
  const playButton = el(
    'button',
    {
      class: 'btn btn--sm',
      attrs: {
        type: 'button',
        'data-tip': 'Plays the video in the system’s player',
        'data-queue-action': 'play',
      },
    },
    [icon('play', 'solid'), 'Play'],
  );
  playButton.addEventListener('click', () => void play(id));
  const cancel = button('cancel', 'Cancel', 'x', () => runOrToast('export.cancel', { id }));
  const remove = button('remove', 'Remove from the list', 'trash-2', () =>
    runOrToast('export.remove', { ids: [id] }),
  );

  const title = el('div', { class: 'queue-item__title' });
  const fileStart = el('span', { class: 'queue-item__file-start' });
  const fileEnd = el('span', { class: 'queue-item__file-end' });
  const file = el('div', { class: 'queue-item__file faint' }, [fileStart, fileEnd]);
  const detail = el('div', { class: 'queue-item__detail' });
  const warnings = el('ul', {
    class: 'queue-item__warnings',
    attrs: { 'data-queue-warnings': '' },
  });
  const note = el('div', { class: 'queue-item__note', attrs: { 'data-queue-note': 'loudness' } });
  const done = el('span');
  const bar = el('div', { class: 'queue-item__bar' }, [done]);
  const text = el('div', { class: 'queue-item__text' });
  const state = el('span', { class: 'queue-item__state' });
  const actions = el('div', { class: 'queue-item__actions' });
  const element = el('div', { class: 'queue-item', attrs: { role: 'listitem' } }, [
    text,
    state,
    actions,
  ]);

  return {
    element,
    show(item, queuedIndex, queuedCount) {
      id = item.id;
      place = queuedIndex;
      element.setAttribute('data-state', item.state);
      element.setAttribute('data-export-id', item.id);
      write(title, item.title);
      const [start, end] = fileNameParts(item.fileName);
      write(fileStart, start);
      write(fileEnd, end);
      file.setAttribute(
        'data-tip',
        item.youtubeFiles === undefined
          ? item.fileName
          : withYoutubeFiles(item.fileName, item.youtubeFiles),
      );
      write(detail, itemDetail(item));
      write(state, STATE_LABELS[item.state]);
      if (item.warnings !== warned) {
        warned = item.warnings;
        warnings.replaceChildren(...warned.map((warning) => el('li', { text: warning })));
      }
      const loudness = loudnessNote(item);
      write(note, loudness ?? '');
      done.style.width = `${progressShare(item.progress) * 100}%`;
      bar.hidden = item.state !== 'running' && item.state !== 'cancelling';
      placeChildren(text, [
        title,
        file,
        detail,
        ...(item.warnings.length > 0 ? [warnings] : []),
        ...(loudness !== null ? [note] : []),
        bar,
      ]);
      const removes = hasUnnamedVideo(item)
        ? 'Remove from the list and delete the video'
        : 'Remove from the list';
      remove.setAttribute('aria-label', removes);
      remove.setAttribute('data-tip', removes);
      const waits = item.state === 'queued';
      placeChildren(actions, [
        ...(waits && queuedIndex > 0 ? [up] : []),
        ...(waits && queuedIndex < queuedCount - 1 ? [down] : []),
        ...(item.state === 'done' ? [playButton, show] : []),
        ...(waits || item.state === 'running' ? [cancel] : []),
        ...(isFinishedItem(item) ? [remove] : []),
      ]);
    },
  };
}
