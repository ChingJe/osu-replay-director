/**
 * Where toasts go: the bottom stack, or the slot a screen gives them in its
 * top bar. Kept apart from the DOM work of `toast.ts` so that the rules can
 * be checked without a browser; an `HTMLElement` is a `ToastContainer`.
 */

/** What placing toasts needs of the element that holds them. */
export interface ToastContainer<T> {
  readonly children: Iterable<T>;
  readonly isConnected: boolean;
  readonly childElementCount: number;
  readonly lastElementChild: { remove(): void } | null;
  prepend(toast: T): void;
  replaceChildren(...toasts: T[]): void;
}

/** At most this many toasts show in the bottom stack, and in a slot. */
const MAX_TOASTS = 3;
const MAX_TOASTS_IN_SLOT = 1;

export class ToastPlacement<T extends object> {
  private readonly createRegion: () => ToastContainer<T>;
  private region: ToastContainer<T> | null = null;
  private slot: ToastContainer<T> | null = null;
  private covered = false;
  /** The toasts that stay at the bottom whatever slot a screen gives. */
  private readonly inPage = new WeakSet<T>();
  private readonly leaving = new WeakSet<T>();

  /**
   * @param createRegion Makes the bottom stack (and puts it on the page);
   *   called again when the one made before is no longer on the page.
   */
  constructor(createRegion: () => ToastContainer<T>) {
    this.createRegion = createRegion;
  }

  /**
   * Shows toasts in `slot` (a place in a top bar) from now on, one at a time;
   * `null` puts them back at the bottom. The newest toast already at the
   * bottom moves into the slot and the others go, so none is left covering
   * the screen that asked for the slot; those that are `inPage` stay.
   */
  setSlot(slot: ToastContainer<T> | null): void {
    this.slot = slot;
    if (slot === null || this.region === null || this.covered) return;
    const all = [...this.region.children];
    const newest = all.find((toast) => !this.inPage.has(toast) && !this.leaving.has(toast));
    this.region.replaceChildren(...all.filter((toast) => this.inPage.has(toast)));
    if (newest !== undefined) slot.replaceChildren(newest);
  }

  /**
   * While a modal dialog covers the page nothing in a slot can be pressed: every toast is in the
   * bottom stack, which the dialog takes in. Afterwards the slot has the newest again.
   */
  setCovered(covered: boolean): void {
    if (covered === this.covered) return;
    this.covered = covered;
    if (!this.slot?.isConnected) return;
    if (!covered) this.setSlot(this.slot);
    else for (const toast of [...this.slot.children]) this.add(toast);
  }

  /**
   * Adds a toast as the newest: into the slot while it is on the page and no dialog covers it,
   * otherwise into the bottom stack. The oldest go when there are too many. A toast that is
   * `inPage` goes to the bottom stack even then (a message too long for the slot).
   */
  add(toast: T, inPage = false): void {
    if (inPage) this.inPage.add(toast);
    const slot = !inPage && !this.covered && this.slot?.isConnected ? this.slot : null;
    const host = slot ?? this.bottomStack();
    // The bottom stack shows its children bottom-up, so the newest goes to
    // the bottom; in a slot the newest is the only one left.
    host.prepend(toast);
    const max = slot ? MAX_TOASTS_IN_SLOT : MAX_TOASTS;
    while (host.childElementCount > max) host.lastElementChild?.remove();
  }

  /** `toast` was dismissed and is fading: no slot is kept for it. */
  leaves(toast: T): void {
    this.leaving.add(toast);
  }

  private bottomStack(): ToastContainer<T> {
    if (this.region === null || !this.region.isConnected) this.region = this.createRegion();
    return this.region;
  }
}

/**
 * Gives a toast's message its full text as a tooltip when it does not fit
 * (a slot cuts long messages short), and none when it does.
 */
export function titleIfTruncated(
  message: Pick<HTMLElement, 'scrollWidth' | 'clientWidth' | 'textContent' | 'title'>,
): void {
  message.title = message.scrollWidth > message.clientWidth ? (message.textContent ?? '') : '';
}
