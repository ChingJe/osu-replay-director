/**
 * The export queue panel: a toolbar button with the running job's progress ring opens a panel
 * listing the jobs (title, file name, state, progress with frames, render speed and time left),
 * with cancel, remove, move up and down, pause and resume, and "Show in folder" for finished
 * ones. It follows `export.changed` and `export.progress`.
 */

import { isFinishedItem } from '@ord/core';
import type { ExportQueueItem, ExportQueueState, IpcChannel, IpcRequest } from '@ord/core';
import { el } from '../dom.ts';
import { call, onEvent } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import {
  STATE_LABELS,
  itemDetail,
  loudnessNote,
  progressShare,
  runningItem,
  withProgress,
} from './queue-model.ts';

export interface QueuePanel {
  /** The toolbar button (to place in the top bar). */
  readonly button: HTMLElement;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Radius of the progress ring (on a 24 x 24 grid). */
const RING_RADIUS = 11;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function progressRing(): { svg: SVGSVGElement; set(share: number): void } {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'queue-ring');
  svg.setAttribute('aria-hidden', 'true');
  const arc = document.createElementNS(SVG_NS, 'circle');
  for (const [name, value] of Object.entries({ cx: '12', cy: '12', r: String(RING_RADIUS) })) {
    arc.setAttribute(name, value);
  }
  arc.setAttribute('stroke-dasharray', String(RING_LENGTH));
  svg.append(arc);
  return {
    svg,
    set(share) {
      arc.setAttribute('stroke-dashoffset', String(RING_LENGTH * (1 - share)));
    },
  };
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
function runOrToast<C extends IpcChannel>(channel: C, request: IpcRequest<C>): void {
  call(channel, request).catch((error: unknown) => {
    console.error(error);
    showToast(describeError(error), 'error');
  });
}

/** The buttons of an export's row: move, show, cancel and remove, as its state allows. */
function itemActions(item: ExportQueueItem, queuedIndex: number, queuedCount: number): HTMLElement {
  const actions = el('div', { class: 'queue-item__actions' });
  const add = (name: string, label: string, iconName: IconName, action: () => void): void => {
    const control = actionButton(name, label, iconName);
    control.addEventListener('click', action);
    actions.append(control);
  };
  if (item.state === 'queued') {
    if (queuedIndex > 0) {
      add('up', 'Move up', 'arrow-up', () =>
        runOrToast('export.move', { id: item.id, index: queuedIndex - 1 }),
      );
    }
    if (queuedIndex < queuedCount - 1) {
      add('down', 'Move down', 'arrow-down', () =>
        runOrToast('export.move', { id: item.id, index: queuedIndex + 1 }),
      );
    }
  }
  if (item.state === 'done') {
    add('show', 'Show in folder', 'folder', () => runOrToast('export.showFile', { id: item.id }));
  }
  if (item.state === 'queued' || item.state === 'running') {
    add('cancel', 'Cancel', 'x', () => runOrToast('export.cancel', { id: item.id }));
  }
  if (isFinishedItem(item)) {
    add('remove', 'Remove from the list', 'trash-2', () =>
      runOrToast('export.remove', { ids: [item.id] }),
    );
  }
  return actions;
}

/** The row of one export in the panel, with the actions its state allows. */
function queueItemRow(
  item: ExportQueueItem,
  queuedIndex: number,
  queuedCount: number,
): HTMLElement {
  const actions = itemActions(item, queuedIndex, queuedCount);
  const bar = el('div', { class: 'queue-item__bar' }, [el('span')]);
  (bar.firstElementChild as HTMLElement).style.width = `${progressShare(item.progress) * 100}%`;
  bar.hidden = item.state !== 'running' && item.state !== 'cancelling';
  return el(
    'div',
    {
      class: 'queue-item',
      attrs: { role: 'listitem', 'data-state': item.state, 'data-export-id': item.id },
    },
    [
      el('div', { class: 'queue-item__text' }, [
        el('div', { class: 'queue-item__title', text: item.title }),
        el('div', { class: 'queue-item__file faint', text: item.fileName }),
        el('div', { class: 'queue-item__detail', text: itemDetail(item) }),
        ...(item.warnings.length === 0
          ? []
          : [
              el(
                'ul',
                { class: 'queue-item__warnings', attrs: { 'data-queue-warnings': '' } },
                item.warnings.map((warning) => el('li', { text: warning })),
              ),
            ]),
        ...(loudnessNote(item) === null
          ? []
          : [
              el('div', {
                class: 'queue-item__note',
                text: loudnessNote(item)!,
                attrs: { 'data-queue-note': 'loudness' },
              }),
            ]),
        bar,
      ]),
      el('span', { class: 'queue-item__state', text: STATE_LABELS[item.state] }),
      actions,
    ],
  );
}

export function createQueuePanel(): QueuePanel {
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let state: ExportQueueState = { items: [], paused: false };
  let open = false;
  /** Whether an event already brought the queue (newer than the first answer may be). */
  let heard = false;

  const ring = progressRing();
  const count = el('span', { class: 'queue-button__count' });
  const button = el('button', {
    class: 'icon-btn queue-button',
    attrs: {
      id: 'export-queue-button',
      type: 'button',
      'aria-label': 'Export queue',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      'data-tip': 'Export queue',
    },
  });
  button.append(ring.svg, icon('list-video'), count);

  const pauseButton = el('button', {
    class: 'btn btn--sm',
    attrs: { type: 'button', 'data-queue-action': 'pause' },
  });
  const clearButton = el('button', {
    class: 'btn btn--sm',
    attrs: { type: 'button', 'data-queue-action': 'clear' },
  });
  clearButton.append(icon('list-x'), 'Clear finished');
  const list = el('div', { class: 'queue-panel__list', attrs: { role: 'list' } });
  const panel = el(
    'div',
    {
      class: 'queue-panel',
      attrs: { role: 'dialog', 'aria-label': 'Export queue', id: 'export-queue' },
    },
    [
      el('div', { class: 'queue-panel__head' }, [
        el('h4', { text: 'Exports' }),
        el('span', { class: 'queue-panel__paused', text: 'Paused' }),
        el('span', { class: 'toolbar__spacer' }),
        clearButton,
        pauseButton,
      ]),
      list,
    ],
  );
  panel.hidden = true;
  document.body.append(panel);

  function renderButton(): void {
    const running = runningItem(state);
    const waiting = state.items.filter((item) => !isFinishedItem(item)).length;
    ring.set(running ? progressShare(running.progress) : 0);
    button.classList.toggle('is-running', running !== null);
    count.textContent = waiting > 0 ? String(waiting) : '';
    count.hidden = waiting === 0;
    // An empty queue keeps its button out of the crowded top bars.
    button.hidden = state.items.length === 0 && !open;
  }

  function renderPanel(): void {
    if (!open) return;
    pauseButton.replaceChildren(
      icon(state.paused ? 'play' : 'pause'),
      state.paused ? 'Resume' : 'Pause',
    );
    panel.classList.toggle('is-paused', state.paused);
    clearButton.hidden = !state.items.some(isFinishedItem);
    const queued = state.items.filter((item) => item.state === 'queued');
    if (state.items.length === 0) {
      list.replaceChildren(
        el('p', {
          class: 'queue-panel__empty faint',
          text: 'No exports yet. Export a video from the playback screen or the studio (Ctrl+E).',
        }),
      );
      return;
    }
    list.replaceChildren(
      ...state.items.map((item) => queueItemRow(item, queued.indexOf(item), queued.length)),
    );
  }

  function render(): void {
    renderButton();
    renderPanel();
  }

  function place(): void {
    const rect = button.getBoundingClientRect();
    panel.style.top = `${Math.round(rect.bottom + 6)}px`;
    panel.style.right = `${Math.max(8, Math.round(window.innerWidth - rect.right))}px`;
  }

  function setOpen(next: boolean): void {
    open = next;
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      place();
      renderPanel();
    } else {
      renderButton();
    }
  }

  button.addEventListener('click', () => setOpen(!open), listen);
  pauseButton.addEventListener(
    'click',
    () => runOrToast('export.setPaused', { paused: !state.paused }),
    listen,
  );
  clearButton.addEventListener(
    'click',
    () => {
      const ids = state.items.filter(isFinishedItem).map((item) => item.id);
      if (ids.length > 0) runOrToast('export.remove', { ids });
    },
    listen,
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as Node | null;
      if (open && target && !panel.contains(target) && !button.contains(target)) setOpen(false);
    },
    listen,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (open && event.code === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        setOpen(false);
      }
    },
    { ...listen, capture: true },
  );
  window.addEventListener('resize', () => open && place(), listen);

  const stops = [
    onEvent(window.ord, 'export.changed', (next) => {
      heard = true;
      state = next;
      render();
    }),
    onEvent(window.ord, 'export.progress', ({ id, progress }) => {
      state = withProgress(state, id, progress);
      render();
    }),
  ];
  call('export.queue', {})
    .then((initial) => {
      const dropped = initial.droppedOldJobs ?? 0;
      if (dropped > 0) {
        showToast(
          `${dropped} export${dropped === 1 ? '' : 's'} made by an earlier version ${dropped === 1 ? 'was' : 'were'} not finished and ${dropped === 1 ? 'was' : 'were'} removed from the queue. Add ${dropped === 1 ? 'it' : 'them'} again from the studio.`,
          'warning',
          { durationMs: 12_000 },
        );
      }
      if (lifetime.signal.aborted || heard) return;
      state = initial;
      render();
    })
    .catch((error: unknown) => console.warn('The export queue could not be read:', error));
  render();

  return {
    button,
    dispose() {
      lifetime.abort();
      for (const stop of stops) stop();
      panel.remove();
    },
  };
}
