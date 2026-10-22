/**
 * Closing the popups (the select's listbox, the dropdown menus) when the user leaves them,
 * against stand-ins for the window and the document.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeWhenLeft } from '../src/ui/dismiss.ts';
import type { LeaveCause } from '../src/ui/dismiss.ts';

let fakeWindow: EventTarget;
let fakeDocument: EventTarget;

beforeEach(() => {
  fakeWindow = new EventTarget();
  fakeDocument = new EventTarget();
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A popup that counts as containing whatever `inside` says, and notes why it closed. */
function openPopup(inside: boolean) {
  const closes: LeaveCause[] = [];
  const lifetime = new AbortController();
  closeWhenLeft(
    () => inside,
    (cause) => void closes.push(cause),
    lifetime.signal,
  );
  return { closes, lifetime };
}

describe('an open popup', () => {
  it('closes when the window loses the focus', () => {
    const { closes } = openPopup(true);
    fakeWindow.dispatchEvent(new Event('blur'));
    expect(closes).toEqual(['blur']);
  });

  it('closes on a press outside it, and stays open on a press inside', () => {
    expect(openPopup(true).closes).toEqual([]);
    fakeDocument.dispatchEvent(new Event('pointerdown'));
    const outside = openPopup(false);
    fakeDocument.dispatchEvent(new Event('pointerdown'));
    expect(outside.closes).toEqual(['pointer']);
  });

  it('stops listening once closed', () => {
    const { closes, lifetime } = openPopup(false);
    lifetime.abort();
    fakeWindow.dispatchEvent(new Event('blur'));
    fakeDocument.dispatchEvent(new Event('pointerdown'));
    expect(closes).toEqual([]);
  });
});
