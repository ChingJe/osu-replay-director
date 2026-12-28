import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, fireOnDocument, installFakeDom } from './fake-dom.ts';

const DELAY_MS = 500;

let first: FakeElement;
let second: FakeElement;
let child: FakeElement;
let blank: FakeElement;

/** A button with the tip `text` on the page. */
function button(text: string): FakeElement {
  const made = new FakeElement('button');
  made.setAttribute('data-tip', text);
  FakeElement.body.append(made);
  return made;
}

const over = (target: FakeElement): boolean => fireOnDocument('pointerover', { target });

/** The text of the tip that is up; null when none is. */
function shownTip(): string | null {
  const tip = FakeElement.body.querySelector('.tooltip');
  return tip?.classList.contains('is-open') === true ? tip.textContent : null;
}

beforeEach(async () => {
  vi.useFakeTimers();
  installFakeDom();
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('window', {
    innerWidth: 1280,
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  });
  // The tooltips are installed once per page: each test has its own.
  vi.resetModules();
  const { installTooltips } = await import('../src/ui/tooltip.ts');
  installTooltips();
  first = button('First');
  second = button('Second');
  child = new FakeElement('span');
  first.append(child);
  blank = new FakeElement('div');
  FakeElement.body.append(blank);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a tooltip waiting to show', () => {
  it('shows after the pointer rests on its control, and goes when it leaves', () => {
    over(first);
    vi.advanceTimersByTime(DELAY_MS);
    expect(shownTip()).toBe('First');
    over(blank);
    expect(shownTip()).toBeNull();
  });

  it('does not show once the pointer has moved off to where there is none', () => {
    over(first);
    vi.advanceTimersByTime(DELAY_MS - 100);
    over(blank);
    vi.advanceTimersByTime(DELAY_MS);
    expect(shownTip()).toBeNull();
  });

  it('waits its whole time again when the pointer comes back to its control', () => {
    over(first);
    vi.advanceTimersByTime(DELAY_MS - 100);
    over(blank);
    vi.advanceTimersByTime(50);
    over(first);
    vi.advanceTimersByTime(DELAY_MS - 1);
    expect(shownTip()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(shownTip()).toBe('First');
  });

  it('does not show for a control that was removed while it waited', () => {
    over(first);
    first.remove();
    vi.advanceTimersByTime(DELAY_MS);
    expect(shownTip()).toBeNull();
  });

  it('is that of the control the pointer moved to', () => {
    over(first);
    vi.advanceTimersByTime(DELAY_MS - 100);
    over(second);
    vi.advanceTimersByTime(DELAY_MS - 1);
    expect(shownTip()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(shownTip()).toBe('Second');
  });

  it('keeps its time when the pointer moves onto a child of the same control', () => {
    over(first);
    vi.advanceTimersByTime(DELAY_MS - 100);
    over(child);
    vi.advanceTimersByTime(100);
    expect(shownTip()).toBe('First');
  });
});
