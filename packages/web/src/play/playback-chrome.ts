/**
 * The page of the playback screen: the top bar (back, title, toasts, the project menu, the queue,
 * the skin menu, settings, and at the far right the export button, the bar's one primary button),
 * the picture's area and the bar below it; and what it shows when the playback could not load.
 */

import { logToApp } from '../page-log.ts';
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
  /** The top bar's first control after the toasts: the studio's own controls go before it. */
  readonly controlsAnchor: HTMLElement;
  /**
   * Puts the player's skin controls (the beatmap skin's marker and the skin menu) in the top bar,
   * in place of the ones there; none takes them out. The studio's top bar has none.
   */
  setSkinControls(controls: readonly HTMLElement[]): void;
  /** Adds controls to the top bar, left of the skin controls (or where they would be). */
  addControls(...controls: readonly HTMLElement[]): void;
}

export interface ChromeOptions {
  readonly title: string;
  readonly project: ProjectHost;
  readonly signal: AbortSignal;
  readonly onBack: () => void;
  readonly onExport: () => void;
}

/** Builds the screen into `root`. */
export function buildChrome(root: HTMLElement, options: ChromeOptions): PlaybackChrome {
  const listen = { signal: options.signal };
  const stage = el('div', { class: 'playback-stage', attrs: { 'data-tour': 'picture' } });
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
  // The one primary button of the bar; on a narrow window only its icon shows (playback.css).
  const exportButton = el(
    'button',
    {
      class: 'btn btn--primary btn--sm playback-export',
      attrs: {
        id: 'export-video-button',
        type: 'button',
        'aria-label': 'Export video',
        'data-tip': 'Export video…',
        'data-kbd': 'Ctrl+E',
      },
    },
    [icon('film'), el('span', { class: 'playback-export__label', text: 'Export…' })],
  );
  exportButton.addEventListener('click', () => options.onExport(), listen);
  const settings = settingsButton(() => openSettings('playback'));
  const projectMenu = projectMenuButton(options.project);
  const top = el('div', { class: 'playback-top' }, [
    back,
    title,
    toastSlot,
    projectMenu,
    queuePanel.button,
    settings,
    el('span', { class: 'toolbar__sep playback-export__sep' }),
    exportButton,
  ]);
  const bottom = el('div', { class: 'playback-bottom' });
  const screen = el('div', { class: 'playback', attrs: { 'data-state': 'loading' } }, [
    top,
    view,
    bottom,
  ]);
  root.replaceChildren(screen);
  setToastSlot(toastSlot);
  let skinControls: readonly HTMLElement[] = [];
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
    controlsAnchor: projectMenu,
    setSkinControls(controls) {
      for (const control of skinControls) control.remove();
      settings.before(...controls);
      skinControls = controls;
    },
    addControls(...controls) {
      (skinControls[0] ?? settings).before(...controls);
    },
  };
}

export function setScreenState(chrome: PlaybackChrome, state: 'loading' | 'ready' | 'error'): void {
  chrome.screen.dataset.state = state;
}

/**
 * Shows that the play could not be loaded, and why. `undo`, when there is one, is the step that
 * caused the load (a change of Auto's mods): the message has an `Undo` that takes it back.
 */
export function showLoadFailure(
  chrome: PlaybackChrome,
  replay: boolean,
  error: unknown,
  undo: (() => void) | null = null,
): void {
  console.error(error);
  logToApp('error', 'A play could not be opened.', error);
  setScreenState(chrome, 'error');
  const message = loadErrorMessage(error);
  const undoButton = el(
    'button',
    {
      class: 'btn btn--sm',
      attrs: {
        type: 'button',
        'data-player': 'load-undo',
        'data-tip': 'Take back the change of mods that could not be loaded',
        'data-kbd': 'Ctrl+Z',
      },
    },
    ['Undo'],
  );
  undoButton.addEventListener('click', () => undo?.(), { once: true });
  chrome.status.replaceChildren(
    el('div', { class: 'empty' }, [
      el('div', { class: 'empty__icon' }, [icon('circle-x')]),
      el('h4', {
        text: replay ? 'Cannot play this replay' : 'Cannot play this difficulty',
      }),
      el('p', { text: message }),
      ...(undo === null ? [] : [undoButton]),
    ]),
  );
  chrome.status.hidden = false;
}
