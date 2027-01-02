import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCloseGuard } from '../src/windows/close-guard.ts';
import { beforeQuit, watchPage } from '../src/windows/quit-flow.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(canAsk = true, ready = true) {
  const asked: number[] = [];
  const closed: number[] = [];
  const guard = createCloseGuard({
    timeoutMs: 1000,
    askingTimeoutMs: 60_000,
    ask: () => {
      asked.push(1);
      return canAsk;
    },
  });
  if (ready) guard.answer('ready');
  const prevented: number[] = [];
  const event = { preventDefault: () => prevented.push(1) };
  const close = () => {
    closed.push(1);
    // The window's close event comes again: the guard lets it through.
    guard.onClose(event, close);
  };
  return { guard, asked, closed, prevented, event, close };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('closing the window', () => {
  it('is held back until the page says it is saved, and then goes through', async () => {
    const { guard, asked, closed, prevented, event, close } = setup();
    guard.onClose(event, close);
    expect(prevented).toHaveLength(1);
    expect(asked).toHaveLength(1);
    expect(closed).toEqual([]);
    // Another close while waiting asks nothing more.
    guard.onClose(event, close);
    expect(asked).toHaveLength(1);
    guard.answer('close');
    await flush();
    expect(closed).toHaveLength(1);
    expect(prevented).toHaveLength(2);
  });

  it('closes by itself when the page does not answer in time, or there is no page to ask', async () => {
    const slow = setup();
    slow.guard.onClose(slow.event, slow.close);
    await vi.advanceTimersByTimeAsync(999);
    expect(slow.closed).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(slow.closed).toHaveLength(1);
    const none = setup(false);
    none.guard.onClose(none.event, none.close);
    await flush();
    expect(none.closed).toHaveLength(1);
  });

  it('closes at once, asking nothing, while the page loads for the first time', async () => {
    const loading = setup(true, false);
    loading.guard.onClose(loading.event, loading.close);
    await flush();
    expect(loading.asked).toEqual([]);
    expect(loading.closed).toHaveLength(1);
  });

  it('waits for a page that loads again and asks it then, but not for longer than an answer may take', async () => {
    const { guard, asked, closed, event, close } = setup();
    guard.loading();
    guard.onClose(event, close);
    await vi.advanceTimersByTimeAsync(900);
    expect(asked).toEqual([]);
    expect(closed).toEqual([]);
    guard.answer('ready');
    expect(asked).toHaveLength(1);
    guard.answer('shown');
    await vi.advanceTimersByTimeAsync(5000);
    expect(closed).toEqual([]);
    guard.answer('close');
    await flush();
    expect(closed).toHaveLength(1);

    const never = setup();
    never.guard.loading();
    never.guard.onClose(never.event, never.close);
    await vi.advanceTimersByTimeAsync(999);
    expect(never.closed).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(never.asked).toEqual([]);
    expect(never.closed).toHaveLength(1);
  });

  it('waits for the user as long as it takes once the question is on the screen, but not for the question', async () => {
    const { guard, closed, event, close } = setup();
    guard.onClose(event, close);
    guard.answer('asking');
    await vi.advanceTimersByTimeAsync(59_000);
    expect(closed).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(closed).toHaveLength(1);

    const shown = setup();
    shown.guard.onClose(shown.event, shown.close);
    shown.guard.answer('asking');
    shown.guard.answer('shown');
    await vi.advanceTimersByTimeAsync(24 * 3600_000);
    expect(shown.closed).toEqual([]);
    shown.guard.answer('close');
    await flush();
    expect(shown.closed).toHaveLength(1);
  });

  it('waits for no answer when the session of the user ends', async () => {
    const { guard, closed, event, close } = setup();
    guard.onClose(event, close);
    guard.answer('shown');
    guard.sessionEnds();
    await flush();
    expect(closed).toHaveLength(1);
    const later = setup();
    later.guard.sessionEnds();
    later.guard.onClose(later.event, later.close);
    expect(later.asked).toEqual([]);
    expect(later.prevented).toEqual([]);
  });

  it('closes when the page loads anew under its question', async () => {
    const { guard, closed, event, close } = setup();
    guard.onClose(event, close);
    guard.answer('shown');
    guard.loading();
    await vi.advanceTimersByTimeAsync(1001);
    expect(closed).toHaveLength(1);
  });

  it('asks the page that loaded anew under its question, and waits for its answer', async () => {
    const { guard, asked, closed, event, close } = setup();
    guard.onClose(event, close);
    guard.answer('shown');
    guard.loading();
    await vi.advanceTimersByTimeAsync(900);
    guard.answer('ready');
    expect(asked).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(900);
    guard.answer('shown');
    await vi.advanceTimersByTimeAsync(5000);
    expect(closed).toEqual([]);
    guard.answer('stay');
    await flush();
    expect(closed).toEqual([]);
  });

  it('stays open when the user says stay', async () => {
    const staying = setup();
    staying.guard.onClose(staying.event, staying.close);
    staying.guard.answer('asking');
    staying.guard.answer('stay');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(staying.closed).toEqual([]);
    // Closing again asks again.
    staying.guard.onClose(staying.event, staying.close);
    staying.guard.answer('close');
    await flush();
    expect(staying.closed).toHaveLength(1);
  });

  it('ignores answers nobody asked for', async () => {
    const { guard, closed } = setup();
    guard.answer('close');
    await flush();
    expect(closed).toEqual([]);
  });
});

describe('a page that is gone', () => {
  it('does not keep the window open: it closes when its renderer ends, stops responding or is destroyed', async () => {
    for (const gone of ['render-process-gone', 'unresponsive', 'destroyed'] as const) {
      const { guard, closed, event, close } = setup();
      const listeners = new Map<string, () => void>();
      watchPage({ on: (name, listener) => listeners.set(name, listener) }, guard);
      guard.onClose(event, close);
      // The user is asked, with no time limit; the page dies meanwhile.
      guard.answer('shown');
      listeners.get(gone)!();
      await flush();
      expect(closed, gone).toHaveLength(1);
    }
  });

  it('is asked again once it answers after it had stopped responding', async () => {
    const { guard, asked, closed, event, close } = setup();
    const listeners = new Map<string, () => void>();
    watchPage({ on: (name, listener) => listeners.set(name, listener) }, guard);
    listeners.get('unresponsive')!();
    listeners.get('responsive')!();
    guard.onClose(event, close);
    await flush();
    expect(asked).toEqual([1]);
    expect(closed).toEqual([]);
    guard.answer('close');
    await flush();
    expect(closed).toEqual([1]);
  });

  it('is not waited for while it does not respond, and is asked again after it loaded anew', async () => {
    const hung = setup();
    hung.guard.stalled(true);
    hung.guard.onClose(hung.event, hung.close);
    await flush();
    expect(hung.asked).toEqual([]);
    expect(hung.closed).toEqual([1]);

    const reloaded = setup();
    reloaded.guard.stalled(true);
    reloaded.guard.loading();
    reloaded.guard.answer('ready');
    reloaded.guard.onClose(reloaded.event, reloaded.close);
    expect(reloaded.asked).toEqual([1]);
  });

  it('is not waited for when its renderer ended, also while it loads again', async () => {
    const { guard, asked, closed, event, close } = setup();
    const listeners = new Map<string, () => void>();
    watchPage({ on: (name, listener) => listeners.set(name, listener) }, guard);
    listeners.get('render-process-gone')!();
    listeners.get('did-start-loading')!();
    guard.onClose(event, close);
    await flush();
    expect(asked).toEqual([]);
    expect(closed).toHaveLength(1);
  });
});

describe('quitting', () => {
  it('is held back until the page says it is saved, and goes on only then', async () => {
    const { guard, asked } = setup();
    const events: string[] = [];
    let quitting = false;
    const event = { preventDefault: () => events.push('held') };
    beforeQuit(
      event,
      guard,
      () => {
        quitting = true;
        events.push('proceed');
      },
      () => quitting,
    );
    await flush();
    expect(events).toEqual(['held']);
    expect(asked).toHaveLength(1);
    guard.answer('close');
    await flush();
    expect(events).toEqual(['held', 'proceed']);
    // The quit that follows goes through.
    beforeQuit(
      event,
      guard,
      () => events.push('again'),
      () => quitting,
    );
    expect(events).toEqual(['held', 'proceed']);
  });

  it('does not quit when the user chose to stay, and asks the page once for a quit after a close', async () => {
    const { guard, asked } = setup();
    let proceeded = 0;
    const event = { preventDefault: () => {} };
    beforeQuit(
      event,
      guard,
      () => proceeded++,
      () => false,
    );
    guard.answer('asking');
    guard.answer('stay');
    await flush();
    expect(proceeded).toBe(0);
    // A window that closed first has the page's word already: quitting asks nothing more.
    const closedFirst = setup();
    closedFirst.guard.onClose(closedFirst.event, closedFirst.close);
    closedFirst.guard.answer('close');
    await flush();
    beforeQuit(
      event,
      closedFirst.guard,
      () => proceeded++,
      () => false,
    );
    await flush();
    expect(proceeded).toBe(1);
    expect(closedFirst.asked).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });
});
