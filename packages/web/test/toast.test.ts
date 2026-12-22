import { describe, expect, it } from 'vitest';
import { ToastPlacement, titleIfTruncated } from '../src/ui/toast-placement.ts';
import type { ToastContainer } from '../src/ui/toast-placement.ts';

/** A toast: only its name matters here. */
interface Toast {
  readonly name: string;
  parent: FakeContainer | null;
}

/** An element holding toasts, with the DOM's semantics for the parts used. */
class FakeContainer implements ToastContainer<Toast> {
  isConnected = true;
  readonly toasts: Toast[] = [];
  get childElementCount(): number {
    return this.toasts.length;
  }
  get children(): Iterable<Toast> {
    return this.toasts;
  }
  get lastElementChild(): { remove(): void } | null {
    const last = this.toasts.at(-1);
    return last ? { remove: () => this.detach(last) } : null;
  }
  prepend(toast: Toast): void {
    toast.parent?.detach(toast);
    toast.parent = this;
    this.toasts.unshift(toast);
  }
  replaceChildren(...toasts: Toast[]): void {
    for (const toast of [...this.toasts]) this.detach(toast);
    for (const toast of toasts.reverse()) this.prepend(toast);
  }
  detach(toast: Toast): void {
    const index = this.toasts.indexOf(toast);
    if (index >= 0) this.toasts.splice(index, 1);
    toast.parent = null;
  }
  get names(): string[] {
    return this.toasts.map((toast) => toast.name);
  }
}

function setup() {
  const regions: FakeContainer[] = [];
  const placement = new ToastPlacement<Toast>(() => {
    const region = new FakeContainer();
    regions.push(region);
    return region;
  });
  const add = (name: string, inPage = false): Toast => {
    const toast = { name, parent: null };
    placement.add(toast, inPage);
    return toast;
  };
  return { placement, regions, add };
}

describe('the toast placement', () => {
  it('puts a toast that asks for the page at the bottom although a slot is there', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    add('short');
    add('long', true);
    expect(slot.names).toEqual(['short']);
    expect(regions[0]!.names).toEqual(['long']);
  });

  it('stacks up to three at the bottom, newest first, dropping the oldest', () => {
    const { regions, add } = setup();
    for (const name of ['a', 'b', 'c', 'd']) add(name);
    expect(regions).toHaveLength(1);
    expect(regions[0]!.names).toEqual(['d', 'c', 'b']);
  });

  it('makes a new bottom stack when the old one left the page', () => {
    const { regions, add } = setup();
    add('a');
    regions[0]!.isConnected = false;
    add('b');
    expect(regions).toHaveLength(2);
    expect(regions[1]!.names).toEqual(['b']);
  });

  it('moves the newest toast into a new slot and drops the others', () => {
    const { placement, regions, add } = setup();
    for (const name of ['a', 'b', 'c']) add(name);
    const slot = new FakeContainer();
    placement.setSlot(slot);
    expect(slot.names).toEqual(['c']);
    expect(regions[0]!.names).toEqual([]);
  });

  it('leaves a toast that asked for the page at the bottom when a screen gives a slot', () => {
    const { placement, regions, add } = setup();
    for (const name of ['a', 'b']) add(name);
    add('long', true);
    const slot = new FakeContainer();
    placement.setSlot(slot);
    expect(slot.names).toEqual(['b']);
    expect(regions[0]!.names).toEqual(['long']);
  });

  it('shows one toast at a time in the slot, the newest', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    add('a');
    add('b');
    expect(slot.names).toEqual(['b']);
    expect(regions).toHaveLength(0);
  });

  it('falls back to the bottom stack while the slot is not on the page', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    slot.isConnected = false;
    add('a');
    add('b');
    expect(slot.names).toEqual([]);
    expect(regions[0]!.names).toEqual(['b', 'a']);
  });

  it('goes back to the bottom stack when the slot is taken away', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    add('a');
    placement.setSlot(null);
    add('b');
    add('c');
    expect(regions[0]!.names).toEqual(['c', 'b']);
    // What was in the slot stays there; it goes with the screen that owns it.
    expect(slot.names).toEqual(['a']);
  });

  it('has every toast at the bottom while a dialog covers the page, then as before', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    add('long', true);
    add('a');
    placement.setCovered(true);
    expect(slot.names).toEqual([]);
    expect(regions[0]!.names).toEqual(['a', 'long']);
    add('b');
    expect(regions[0]!.names).toEqual(['b', 'a', 'long']);
    placement.setCovered(false);
    expect(slot.names).toEqual(['b']);
    expect(regions[0]!.names).toEqual(['long']);
  });

  it('gives the slot of a screen that came under the dialog its toast when the dialog closes', () => {
    const { placement, regions, add } = setup();
    placement.setCovered(true);
    add('a');
    const slot = new FakeContainer();
    placement.setSlot(slot);
    expect(regions[0]!.names).toEqual(['a']);
    placement.setCovered(false);
    expect(slot.names).toEqual(['a']);
  });

  it('gives the slot no toast that is fading, but the one before it', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    placement.setCovered(true);
    add('undo');
    placement.leaves(add('fading'));
    placement.setCovered(false);
    expect(slot.names).toEqual(['undo']);
    expect(regions[0]!.names).toEqual([]);
  });

  it('leaves the toasts at the bottom when the slot is gone with its screen', () => {
    const { placement, regions, add } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    placement.setCovered(true);
    add('a');
    slot.isConnected = false;
    placement.setCovered(false);
    expect(slot.names).toEqual([]);
    expect(regions[0]!.names).toEqual(['a']);
  });

  it('moves nothing into a slot when there is no bottom stack yet', () => {
    const { placement, regions } = setup();
    const slot = new FakeContainer();
    placement.setSlot(slot);
    expect(slot.names).toEqual([]);
    expect(regions).toHaveLength(0);
  });
});

describe('the tooltip of a toast message', () => {
  const message = (scrollWidth: number, clientWidth: number) => ({
    scrollWidth,
    clientWidth,
    textContent: 'A message too long for the top bar',
    title: 'stale',
  });

  it('holds the full text when the message is cut short', () => {
    const cut = message(300, 200);
    titleIfTruncated(cut);
    expect(cut.title).toBe('A message too long for the top bar');
  });

  it('is empty when the message fits', () => {
    const fits = message(200, 200);
    titleIfTruncated(fits);
    expect(fits.title).toBe('');
  });
});
