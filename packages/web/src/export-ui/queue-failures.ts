/** Tells of failed exports: one notice, rewritten, and what the queue's button marks. */
import type { ExportQueueState } from '@ord/core';
import { leaveDialogs } from '../ui/dialog.ts';
import { showToast } from '../ui/toast.ts';
import type { ToastHandle } from '../ui/toast.ts';
import { NOTHING_FAILED, watchFailures } from './failure-model.ts';

export class QueueFailures {
  #watch = NOTHING_FAILED;
  #heard = false;
  #notice: ToastHandle | null = null;
  readonly #listeners = new Set<() => void>();
  #open: ((id: string) => void) | null = null;
  /** Takes away what covers the screen the queue is on, dialogs apart. */
  uncover: () => void = () => {};

  get unseen(): number {
    return this.#watch.unseen.size;
  }

  /** The queue as it was asked for: only what is running now can still be told of. */
  begin(state: ExportQueueState): void {
    if (!this.#heard) this.#follow(state);
  }

  changed(state: ExportQueueState): void {
    this.#heard = true;
    this.#follow(state);
  }

  /** The user has the queue before their eyes; it is no look while another window is in front. */
  lookedAt(): void {
    if (this.#watch.unseen.size === 0 || !document.hasFocus()) return;
    this.#watch = { ...this.#watch, unseen: new Set() };
    this.#tell();
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** `open` shows the queue of the current screen at one export; returns what ends that. */
  opensWith(open: (id: string) => void): () => void {
    this.#open = open;
    return () => {
      if (this.#open === open) this.#open = null;
    };
  }

  #follow(state: ExportQueueState): void {
    const { watch, notice } = watchFailures(this.#watch, state.items);
    this.#watch = watch;
    if (notice !== null) {
      this.#notice?.remove();
      this.#notice = showToast(notice.text, 'error', {
        inPage: true,
        onlyInFront: true,
        action: {
          label: 'Show',
          run: () => {
            if (!leaveDialogs()) return false;
            this.uncover();
            this.#open?.(notice.id);
            return true;
          },
        },
      });
    }
    this.#tell();
  }

  #tell(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

/** Those of this page, whichever screen is shown. */
export const queueFailures = new QueueFailures();
