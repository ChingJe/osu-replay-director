/**
 * The project's save state in the studio's header, next to its name: "Unsaved draft" while the
 * play has no project file yet (it is made at the first change, or by Ctrl+S), "Saving…" while a
 * change waits to be written, "Saved · just now" once it is (the time moves on), and "Save failed ·
 * Retry" when a write failed. Ctrl+S writes at once and lights "Saved" for a moment.
 */

import { el } from '../dom.ts';
import { retrySaves } from '../save-guard.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { onWriteStatus, writeStatusOf } from './project-files.ts';
import type { WriteStatus } from './project-files.ts';

/** How long "Saved" stays lit after Ctrl+S, ms. */
export const FLASH_MS = 1700;
/** How often "Saved · 2 min ago" is brought up to date, ms. */
const REFRESH_MS = 15_000;

/** What the chip shows. */
export type SaveState =
  | { readonly kind: 'draft' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'saved'; readonly at: number }
  | { readonly kind: 'failed' };

/**
 * The state from what is known of the writes: a failed write first, then a change waiting, then
 * the last write of this session, then the file the play had when it was opened (`storedAt`, its
 * time; null when it had none: a draft).
 */
export function saveStateOf(status: WriteStatus, storedAt: number | null): SaveState {
  if (status.failed) return { kind: 'failed' };
  if (status.unwritten) return { kind: 'saving' };
  const at = status.savedAt ?? storedAt;
  return at === null ? { kind: 'draft' } : { kind: 'saved', at };
}

/** How long ago `at` was, as the chip says it: "just now", "1 min ago", "3 h ago", "2 days ago". */
export function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** What the project can tell the header. */
export interface SaveStatusHost {
  /** The id of the project's file; null while it is a draft with none. */
  id(): string | null;
  /** The project's name (the play's title, for a draft). */
  name(): string;
  /** When the file the play had at opening was written; null when it had none. */
  storedAt(): number | null;
  /** Calls `listener` when the name, the file or its time changes; returns what stops it. */
  onChange(listener: () => void): () => void;
}

export class SaveStatusChip {
  readonly element: HTMLElement;
  private readonly host: SaveStatusHost;
  private readonly name: HTMLButtonElement;
  private readonly nameText: HTMLElement;
  private readonly chip: HTMLElement;
  private flashUntil = 0;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly refresh: ReturnType<typeof setInterval>;
  private readonly stop: () => void;
  private shown = '';

  /**
   * `openMenu` is called with the name's button when it is pressed (the menu of the versions).
   */
  constructor(host: SaveStatusHost, openMenu: (anchor: HTMLElement) => void) {
    this.host = host;
    this.nameText = el('span', { class: 'studio-project__text', text: host.name() });
    this.name = el(
      'button',
      {
        class: 'studio-project__name',
        attrs: {
          type: 'button',
          'data-studio': 'project-name',
          'aria-haspopup': 'menu',
          'aria-expanded': 'false',
          'data-tip': 'The versions of this replay: switch, Save as…, Rename…',
        },
      },
      [this.nameText, icon('chevron-down', 'sm')],
    );
    this.name.addEventListener('click', () => openMenu(this.name));
    this.chip = el('span', {
      class: 'studio-save',
      attrs: { 'data-studio': 'save-status', role: 'status' },
    });
    this.chip.addEventListener('click', () => {
      if (this.chip.dataset.state !== 'failed') return;
      void retrySaves().then((saved) => {
        if (saved) showToast('Saved.', 'success');
      });
    });
    this.element = el(
      'div',
      { class: 'studio-project', attrs: { 'data-studio': 'project-head' } },
      [this.name, this.chip],
    );
    const stopWrites = onWriteStatus(() => this.update());
    const stopHost = host.onChange(() => this.update());
    this.stop = () => {
      stopWrites();
      stopHost();
    };
    this.refresh = setInterval(() => this.update(), REFRESH_MS);
    this.update();
  }

  /** Ctrl+S wrote the project: "Saved" is lit for a moment (not over a failure). */
  flash(): void {
    if (writeStatusOf(this.host.id()).failed) return;
    this.flashUntil = Date.now() + FLASH_MS;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.update(), FLASH_MS + 20);
    this.update();
  }

  /** Draws the chip for the state as it is, touching the page only when it changed. */
  update(): void {
    const now = Date.now();
    const state = saveStateOf(writeStatusOf(this.host.id()), this.host.storedAt());
    const flashing = state.kind === 'saved' && now < this.flashUntil;
    const text = flashing
      ? 'Saved'
      : state.kind === 'draft'
        ? 'Unsaved draft'
        : state.kind === 'saving'
          ? 'Saving…'
          : state.kind === 'failed'
            ? 'Save failed · Retry'
            : `Saved · ${ago(state.at, now)}`;
    const name = this.host.name();
    const key = `${flashing ? 'flash' : state.kind}|${text}|${name}`;
    if (key === this.shown) return;
    this.shown = key;
    this.nameText.textContent = name;
    this.chip.dataset.state = flashing ? 'flash' : state.kind;
    this.name.dataset.draft = String(state.kind === 'draft');
    const tips: Record<SaveState['kind'], string> = {
      draft:
        'Nothing is written to disk yet. The project file is made the first time you change something, or when you press Ctrl+S.',
      saving: 'Writing the project.',
      saved:
        'The project is written to the library folder. Changes are saved a moment after you make them; Ctrl+S saves at once.',
      failed: 'The project could not be written. Click to try again.',
    };
    this.chip.dataset.tip = tips[state.kind];
    const mark = {
      draft: 'pencil',
      saving: null,
      saved: 'check',
      failed: 'triangle-alert',
    }[state.kind] as 'pencil' | 'check' | 'triangle-alert' | null;
    this.chip.replaceChildren(
      ...(mark === null ? [el('i', { class: 'studio-save__spin' })] : [icon(mark, 'sm')]),
      flashing ? el('b', { text }) : text,
    );
  }

  dispose(): void {
    this.stop();
    clearInterval(this.refresh);
    clearTimeout(this.flashTimer);
  }
}
