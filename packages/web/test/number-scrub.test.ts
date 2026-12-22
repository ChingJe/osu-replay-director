/**
 * Pressing a number field without moving it focuses the field and selects its text, against
 * stand-ins for the page: a frame that comes late (the page is busy drawing) must not select
 * what the user already typed, or the next key would replace it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachScrub } from '../src/ui/number-scrub.ts';

class FakeInput extends EventTarget {
  dataset: Record<string, string> = {};
  classList = { add: () => undefined, remove: () => undefined };
  disabled = false;
  value = '796';
  valueAsNumber = 796;
  selects = 0;
  focus(): void {
    fakeDocument.activeElement = this;
  }
  select(): void {
    this.selects += 1;
  }
  blur(): void {
    fakeDocument.activeElement = null;
  }
}

class FakeDocument extends EventTarget {
  activeElement: unknown = null;
  pointerLockElement: unknown = null;
}

let fakeDocument: FakeDocument;
let frames: (() => void)[];

beforeEach(() => {
  fakeDocument = new FakeDocument();
  frames = [];
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A field that is pressed and let go without moving, as a click does (the click follows). */
function click(): FakeInput {
  const input = new FakeInput();
  attachScrub(input as unknown as HTMLInputElement, { perPixel: 1 }, () => undefined);
  input.dispatchEvent(
    Object.assign(new Event('pointerdown', { cancelable: true }), { button: 0, clientX: 10 }),
  );
  fakeDocument.dispatchEvent(new Event('pointerup'));
  input.dispatchEvent(new Event('click'));
  return input;
}

describe('a number field pressed without moving', () => {
  it('is focused with its text selected, again on the next frame', () => {
    const input = click();
    expect(fakeDocument.activeElement).toBe(input);
    expect(input.selects).toBe(1);
    for (const frame of frames) frame();
    expect(input.selects).toBe(2);
  });

  it('does not select what was typed before the next frame came', () => {
    const input = click();
    input.value = '12';
    input.dispatchEvent(new Event('input'));
    for (const frame of frames) frame();
    expect(input.selects).toBe(1);
  });

  it('does not select on a click that comes after the user started typing', () => {
    const input = new FakeInput();
    attachScrub(input as unknown as HTMLInputElement, { perPixel: 1 }, () => undefined);
    input.dispatchEvent(
      Object.assign(new Event('pointerdown', { cancelable: true }), { button: 0, clientX: 10 }),
    );
    fakeDocument.dispatchEvent(new Event('pointerup'));
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('click'));
    expect(input.selects).toBe(0);
  });
});

describe('a field whose text is no plain number', () => {
  it('is dragged from the value it stands for', () => {
    const input = new FakeInput();
    input.value = '-inf';
    input.valueAsNumber = Number.NaN;
    const live = vi.fn();
    const end = vi.fn();
    attachScrub(
      input as unknown as HTMLInputElement,
      { perPixel: 0.1, min: -60, max: 12, decimals: 1, read: () => -60, live, end },
      () => undefined,
    );
    const at = (type: string, clientX: number) =>
      Object.assign(new Event(type, { cancelable: true }), { button: 0, clientX, movementX: 0 });
    input.dispatchEvent(at('pointerdown', 10));
    // The first move past the threshold starts the drag; what follows counts.
    fakeDocument.dispatchEvent(at('pointermove', 20));
    fakeDocument.dispatchEvent(at('pointermove', 60));
    fakeDocument.dispatchEvent(at('pointerup', 60));
    expect(live.mock.calls.map(([db]) => db)).toEqual([-60, -56]);
    expect(end).toHaveBeenCalledExactlyOnceWith(-56);
  });
});
