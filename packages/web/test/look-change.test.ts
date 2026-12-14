import { describe, expect, it, vi } from 'vitest';
import { notifyLookChange, onLookChange } from '../src/ui/look-change.ts';

describe('the changes of the look', () => {
  it('tell every subscriber, once per change', () => {
    const first = vi.fn();
    const second = vi.fn();
    const stop = new AbortController();
    onLookChange(first, stop.signal);
    onLookChange(second, stop.signal);
    notifyLookChange();
    notifyLookChange();
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(2);
    stop.abort();
  });

  it('stop telling a subscriber whose signal aborted, and never start one that is already aborted', () => {
    const kept = vi.fn();
    const stopped = vi.fn();
    const late = vi.fn();
    const keep = new AbortController();
    const stop = new AbortController();
    onLookChange(kept, keep.signal);
    onLookChange(stopped, stop.signal);
    stop.abort();
    onLookChange(late, stop.signal);
    notifyLookChange();
    expect([kept, stopped, late].map((listener) => listener.mock.calls.length)).toEqual([1, 0, 0]);
    keep.abort();
  });

  it('can be unsubscribed from inside a notification', () => {
    const stop = new AbortController();
    const once = vi.fn(() => stop.abort());
    const other = vi.fn();
    onLookChange(once, stop.signal);
    onLookChange(other, stop.signal);
    notifyLookChange();
    notifyLookChange();
    expect(once).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
  });
});
