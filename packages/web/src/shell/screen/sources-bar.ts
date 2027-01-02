/**
 * The local osu! installations on the library screen: the Rescan button, the
 * scan line (a thin progress line along the bottom of the top bar, with a
 * text in the list's header), and the
 * checks for changes (when the window gains focus and every minute while
 * the screen is shown). It follows the main process's `sources.changed` and
 * `library.scanProgress` events.
 */

import type { IpcEvents, LocalSource, LocalSourceProblem, LocalSourceStatus } from '@ord/core';
import { el } from '../../dom.ts';
import { call, onEvent } from '../../ipc.ts';
import { lockWhilePractising } from '../../ui/practice-lock.ts';
import { helpButton } from '../../help/help-button.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import {
  newProblemNotices,
  scanFraction,
  scanSummary,
  scanText,
} from '../../library/source-model.ts';

/**
 * The problem last noticed per installation, kept for the whole window rather
 * than per bar: the bar is made again each time the library screen is shown.
 */
const noticedProblems = new Map<LocalSource, LocalSourceProblem | undefined>();

/** How often the screen asks for a check for changes while it is shown. */
const CHECK_INTERVAL_MS = 60_000;

export interface SourcesBarOptions {
  /** The states of the installations changed. */
  onStatuses(statuses: readonly LocalSourceStatus[]): void;
  onError(error: unknown): void;
}

export class SourcesBar {
  /** Rescan and its "?", for the top bar. */
  readonly rescanGroup: HTMLElement;
  /** The text of the scan in progress. */
  readonly scanLabel: HTMLElement;
  /** The progress line, placed along the bottom of the top bar. */
  readonly scanLine: HTMLElement;
  private readonly options: SourcesBarOptions;
  private readonly rescanButton: HTMLButtonElement;
  private readonly scanFill = el('i');
  private readonly progress = new Map<LocalSource, IpcEvents['library.scanProgress']>();
  private statuses: LocalSourceStatus[] | null = null;
  /** The states before the Rescan the user asked for, until it ends. */
  private rescanFrom: LocalSourceStatus[] | null = null;
  private readonly stops: (() => void)[] = [];
  private disposed = false;

  constructor(options: SourcesBarOptions) {
    this.options = options;
    this.rescanButton = el(
      'button',
      {
        class: 'btn',
        attrs: {
          id: 'rescan-button',
          type: 'button',
          'data-tip': 'Read the osu! folders and the library folder again',
        },
      },
      [icon('refresh-cw'), 'Rescan'],
    );
    this.rescanButton.addEventListener('click', () => this.rescan());
    this.rescanGroup = el('span', { class: 'btn-with-help' }, [
      lockWhilePractising(this.rescanButton),
      helpButton(
        'rescan',
        'Rescan',
        "Reads osu! stable's osu!.db and lazer's database again to find new beatmaps and replays. The app also does this on start-up, so use it when something you changed does not show up.",
      ),
    ]);
    this.scanLabel = el('span', {
      class: 'scan-text',
      attrs: { id: 'scan-text', 'aria-live': 'polite' },
    });
    this.scanLine = el(
      'div',
      { class: 'scan-line', attrs: { id: 'scan-line', 'aria-hidden': 'true' } },
      [this.scanFill],
    );
  }

  /** Starts following the main process: the current states, events and the regular checks. */
  start(): void {
    const ord = window.ord;
    this.stops.push(
      onEvent(ord, 'sources.changed', ({ statuses }) => this.setStatuses(statuses)),
      onEvent(ord, 'library.scanProgress', (progress) => {
        this.progress.set(progress.source, progress);
        this.render();
      }),
    );
    const check = (): void => {
      call('sources.check', {})
        .then((statuses) => this.setStatuses(statuses))
        .catch((error: unknown) => this.options.onError(error));
    };
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    window.addEventListener('focus', check);
    this.stops.push(
      () => window.clearInterval(timer),
      () => window.removeEventListener('focus', check),
    );
    call('sources.status', {})
      .then((statuses) => this.setStatuses(statuses))
      .catch((error: unknown) => this.options.onError(error));
  }

  dispose(): void {
    this.disposed = true;
    for (const stop of this.stops) stop();
  }

  private rescan(): void {
    if (this.rescanFrom !== null) return;
    this.rescanFrom = this.statuses ?? [];
    this.rescanButton.disabled = true;
    call('sources.rescan', {})
      .then((statuses) => this.setStatuses(statuses))
      .catch((error: unknown) => {
        this.rescanFrom = null;
        this.render();
        this.options.onError(error);
      });
  }

  private setStatuses(statuses: LocalSourceStatus[]): void {
    if (this.disposed) return;
    this.statuses = statuses;
    for (const notice of newProblemNotices(statuses, noticedProblems)) showToast(notice, 'warning');
    for (const status of statuses) {
      if (status.state !== 'scanning') this.progress.delete(status.source);
    }
    const scanning = statuses.some((status) => status.state === 'scanning');
    if (this.rescanFrom !== null && !scanning) {
      showToast(scanSummary(this.rescanFrom, statuses), 'success');
      this.rescanFrom = null;
    }
    this.render();
    this.options.onStatuses(statuses);
  }

  private render(): void {
    const scanning = (this.statuses ?? []).filter((status) => status.state === 'scanning');
    const shown = scanning.find((status) => this.progress.has(status.source)) ?? scanning[0];
    const progress = shown === undefined ? null : (this.progress.get(shown.source) ?? null);
    this.scanLabel.replaceChildren(
      ...(shown === undefined
        ? []
        : [
            el('span', { class: 'spinner' }),
            el('span', { text: scanText(progress, shown.source) }),
          ]),
    );
    this.scanLabel.dataset.state = shown === undefined ? 'idle' : 'scanning';
    this.scanLine.dataset.state = shown === undefined ? 'idle' : 'scanning';
    this.scanFill.style.width = `${scanFraction(progress) * 100}%`;
    this.rescanButton.disabled = this.rescanFrom !== null;
  }
}
