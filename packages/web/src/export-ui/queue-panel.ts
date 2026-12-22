/**
 * The export queue panel: a toolbar button with the running job's progress ring opens a panel
 * listing the jobs (title, file name, state, progress with frames, render speed and time left),
 * with cancel, remove, move up and down, pause and resume, and "Show in folder" for finished
 * ones. It follows `export.changed` and `export.progress`.
 */

import { hasUnnamedVideo, isFinishedItem } from '@ord/core';
import type { ExportQueueItem, ExportQueueState } from '@ord/core';
import { el, placeChildren } from '../dom.ts';
import { call, onEvent } from '../ipc.ts';
import { icon } from '../ui/icons.ts';
import { showLongNotice } from '../ui/long-notice.ts';
import { showToast } from '../ui/toast.ts';
import { progressShare, runningItem, withProgress } from './queue-model.ts';
import { createQueueRow, runOrToast } from './queue-row.ts';
import type { QueueRow } from './queue-row.ts';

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

/** Whether "Clear finished" takes `item` away: not when that would delete a complete video. */
function isClearable(item: ExportQueueItem): boolean {
  return isFinishedItem(item) && !hasUnnamedVideo(item);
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
  const empty = el('p', {
    class: 'queue-panel__empty faint',
    text: 'No exports yet. Export a video from the playback screen or the studio (Ctrl+E).',
  });
  /** Whether the pause button shows the queue as paused; null before it shows anything. */
  let pauseShown: boolean | null = null;
  /** The rows of the listed exports, by id: a row stays the same element while it is listed. */
  let rows = new Map<string, QueueRow>();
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
    if (pauseShown !== state.paused) {
      // Only then: a press whose icon is replaced before it ends is no click.
      pauseShown = state.paused;
      pauseButton.replaceChildren(
        icon(state.paused ? 'play' : 'pause'),
        state.paused ? 'Resume' : 'Pause',
      );
    }
    panel.classList.toggle('is-paused', state.paused);
    clearButton.hidden = !state.items.some(isClearable);
    const queued = state.items.filter((item) => item.state === 'queued');
    rows = new Map(
      state.items.map((item) => {
        const row = rows.get(item.id) ?? createQueueRow();
        row.show(item, queued.indexOf(item), queued.length);
        return [item.id, row];
      }),
    );
    placeChildren(list, rows.size === 0 ? [empty] : [...rows.values()].map((row) => row.element));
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
      const ids = state.items.filter(isClearable).map((item) => item.id);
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
      if (initial.newerQueueFile !== undefined) {
        showLongNotice(
          `The export queue has exports made by a newer version of osu-replay-director. Update the app to make them; the list was kept as ${initial.newerQueueFile}.`,
        );
      }
      if (initial.unsaved === true) {
        showLongNotice(
          'The file of the export queue could not be used, so it was left as it is. What you export now is made, but the queue is not kept when the app closes. Close programs that may have the file open, then start the app again.',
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
