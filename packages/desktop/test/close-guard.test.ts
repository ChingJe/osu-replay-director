import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCloseGuard } from '../src/close-guard.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(canAsk = true) {
  const asked: number[] = [];
  const closed: number[] = [];
  const guard = createCloseGuard({
    timeoutMs: 1000,
    ask: () => {
      asked.push(1);
      return canAsk;
    },
  });
  const prevented: number[] = [];
  const event = { preventDefault: () => prevented.push(1) };
  const close = () => {
    closed.push(1);
    // The window's close event comes again: the guard lets it through.
    guard.onClose(event, close);
  };
  return { guard, asked, closed, prevented, event, close };
}

describe('closing the window', () => {
  it('is held back until the page says it is saved, and then goes through', () => {
    const { guard, asked, closed, prevented, event, close } = setup();
    guard.onClose(event, close);
    expect(prevented).toHaveLength(1);
    expect(asked).toHaveLength(1);
    expect(closed).toEqual([]);
    // Another close while waiting asks nothing more.
    guard.onClose(event, close);
    expect(asked).toHaveLength(1);
    guard.answer('close');
    expect(closed).toHaveLength(1);
    expect(prevented).toHaveLength(2);
  });

  it('closes by itself when the page does not answer in time, or there is no page', () => {
    const slow = setup();
    slow.guard.onClose(slow.event, slow.close);
    vi.advanceTimersByTime(999);
    expect(slow.closed).toEqual([]);
    vi.advanceTimersByTime(2);
    expect(slow.closed).toHaveLength(1);
    const none = setup(false);
    none.guard.onClose(none.event, none.close);
    expect(none.closed).toHaveLength(1);
  });

  it('waits as long as the user is deciding, and stays open when the user says stay', () => {
    const { guard, closed, event, close } = setup();
    guard.onClose(event, close);
    guard.answer('asking');
    vi.advanceTimersByTime(60_000);
    expect(closed).toEqual([]);
    guard.answer('stay');
    expect(closed).toEqual([]);
    // Closing again asks again.
    guard.onClose(event, close);
    guard.answer('close');
    expect(closed).toHaveLength(1);
  });

  it('ignores answers nobody asked for', () => {
    const { guard, closed } = setup();
    guard.answer('close');
    expect(closed).toEqual([]);
  });
});
