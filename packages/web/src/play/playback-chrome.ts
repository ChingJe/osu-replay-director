/**
 * The page of the playback screen: the top bar (back, title, toasts, export, the project menu,
 * the queue, the skin menu, settings), the picture's area and the bar below it; and what it shows
 * when the playback could not load.
 */

import { el } from '../dom.ts';
import { createQueuePanel } from '../export-ui/queue-panel.ts';
import type { QueuePanel } from '../export-ui/queue-panel.ts';
import { openSettings } from '../settings/settings-screen.ts';
import { icon } from '../ui/icons.ts';
import { setToastSlot } from '../ui/toast.ts';
import type { ProjectHost } from '../studio/versions/project-host.ts';
import { loadErrorMessage } from './load-error.ts';
import { projectMenuButton, settingsButton } from './top-buttons.ts';

export interface PlaybackChrome {
  /** The whole screen; its `data-state` is `loading`, `ready` or `error`. */
  readonly screen: HTMLElement;
  /** The picture's area and the notes on it. */
  readonly view: HTMLElement;
  readonly stage: HTMLElement;
  /** The note over the picture while loading, and the failure when it could not. */
  readonly status: HTMLElement;
  readonly title: HTMLElement;
  readonly top: HTMLElement;
  /** The player's control bar goes in here. */
  readonly bottom: HTMLElement;
  readonly queuePanel: QueuePanel;
  readonly exportButton: HTMLElement;
  /** The marker of the beatmap's skin, left of the skin menu in the top bar (the Auto controls go before it). */
  readonly skinMarker: HTMLElement;
}

export interface ChromeOptions {
  readonly title: string;
  readonly project: ProjectHost;
  readonly skinMenu: HTMLElement;
  readonly skinMarker: HTMLElement;
  readonly signal: AbortSignal;
  readonly onBack: () => void;
  readonly onExport: () => void;
}

/** Builds the screen into `root`. */
export function buildChrome(root: HTMLElement, options: ChromeOptions): PlaybackChrome {
  const listen = { signal: options.signal };
  const stage = el('div', { class: 'playback-stage' });
  const status = el('div', { class: 'playback-status', text: 'Loading…' });
  const view = el('div', { class: 'playback-view' }, [stage, status]);
  const back = el(
    'button',
    {
      class: 'btn btn--ghost btn--sm',
      attrs: { type: 'button', 'data-tip': 'Back to the library', 'data-kbd': 'Esc' },
    },
    [icon('chevron-left'), 'Library'],
  );
  back.addEventListener('click', () => options.onBack(), listen);
  const title = el('span', { class: 'playback-title', text: options.title });
  // Toasts go in the top bar so that they never cover the output frame.
  const toastSlot = el('div', { class: 'toast-slot' });
  const queuePanel = createQueuePanel();
  const exportButton = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        id: 'export-video-button',
        type: 'button',
        'aria-label': 'Export video',
        'data-tip': 'Export video…',
        'data-kbd': 'Ctrl+E',
      },
    },
    [icon('film')],
  );
  exportButton.addEventListener('click', () => options.onExport(), listen);
  const settings = settingsButton(() => openSettings('playback'));
  const top = el('div', { class: 'playback-top' }, [
    back,
    title,
    toastSlot,
    exportButton,
    projectMenuButton(options.project),
    queuePanel.button,
    options.skinMarker,
    options.skinMenu,
    settings,
  ]);
  const bottom = el('div', { class: 'playback-bottom' });
  const screen = el('div', { class: 'playback', attrs: { 'data-state': 'loading' } }, [
    top,
    view,
    bottom,
  ]);
  root.replaceChildren(screen);
  setToastSlot(toastSlot);
  return {
    screen,
    view,
    stage,
    status,
    title,
    top,
    bottom,
    queuePanel,
    exportButton,
    skinMarker: options.skinMarker,
  };
}

export function setScreenState(chrome: PlaybackChrome, state: 'loading' | 'ready' | 'error'): void {
  chrome.screen.dataset.state = state;
}

/** Shows that the play could not be loaded, and why. */
export function showLoadFailure(chrome: PlaybackChrome, replay: boolean, error: unknown): void {
  console.error(error);
  setScreenState(chrome, 'error');
  const message = loadErrorMessage(error);
  chrome.status.replaceChildren(
    el('div', { class: 'empty' }, [
      el('div', { class: 'empty__icon' }, [icon('circle-x')]),
      el('h4', {
        text: replay ? 'Cannot play this replay' : 'Cannot play this difficulty',
      }),
      el('p', { text: message }),
    ]),
  );
  chrome.status.hidden = false;
}
