/**
 * The render window's life: it exists while the export queue has work, goes a minute after, and
 * fails the running job when it dies with it.
 */
import { describe, expect, it } from 'vitest';
import type { ExportQueueItem, ExportQueueState } from '@ord/core';
import {
  RENDER_WINDOW_IDLE_MS,
  RENDER_WINDOW_MAX_RESTARTS,
  RENDER_WINDOW_RESTART_MS,
  RenderWindowKeeper,
  queueHasWork,
} from '../src/windows/render-window-keeper.ts';
import type { RenderWindowLike } from '../src/windows/render-window-keeper.ts';

class FakeWindow implements RenderWindowLike {
  destroyed = false;
  private readonly listeners = new Map<string, (() => void)[]>();
  readonly webContents = {
    on: (event: string, listener: () => void) => this.listen(event, listener),
  };
  isDestroyed(): boolean {
    return this.destroyed;
  }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('closed');
  }
  on(event: string, listener: () => void): void {
    this.listen(event, listener);
  }
  emit(event: string): void {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }
  private listen(event: string, listener: () => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }
}

function state(states: ExportQueueItem['state'][], paused = false): ExportQueueState {
  return {
    items: states.map((s, i) => ({ id: String(i), state: s }) as ExportQueueItem),
    paused,
  };
}

function setUp() {
  const windows: FakeWindow[] = [];
  const timers: { callback: () => void; ms: number; cancelled: boolean }[] = [];
  const warnings: string[] = [];
  /** Whether the next window cannot be made. */
  const system = { broken: false };
  let lost = 0;
  let gaveUp = 0;
  const keeper = new RenderWindowKeeper<FakeWindow>({
    create: () => {
      if (system.broken) throw new Error('no window');
      const window = new FakeWindow();
      windows.push(window);
      return window;
    },
    lost: () => {
      lost++;
    },
    gaveUp: () => {
      gaveUp++;
    },
    warn: (message) => warnings.push(message),
    setTimer: (callback, ms) => {
      const timer = { callback, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  return { keeper, windows, timers, system, warnings, lost: () => lost, gaveUp: () => gaveUp };
}

describe('the render window', () => {
  it('has work while a job runs or one is due', () => {
    expect(queueHasWork(state([]))).toBe(false);
    expect(queueHasWork(state(['done', 'failed', 'cancelled']))).toBe(false);
    expect(queueHasWork(state(['queued']))).toBe(true);
    expect(queueHasWork(state(['queued'], true))).toBe(false);
    expect(queueHasWork(state(['running'], true))).toBe(true);
    expect(queueHasWork(state(['cancelling']))).toBe(true);
  });

  it('is made when work comes and closed a minute after it ran out', () => {
    const { keeper, windows, timers } = setUp();
    keeper.queueChanged(state([]));
    expect(windows).toHaveLength(0);
    keeper.queueChanged(state(['queued']));
    keeper.queueChanged(state(['running']));
    expect(windows).toHaveLength(1);
    keeper.queueChanged(state(['done']));
    expect(timers).toHaveLength(1);
    expect(timers[0]!.ms).toBe(RENDER_WINDOW_IDLE_MS);
    // Work again within the minute: the same window, the timer stopped.
    keeper.queueChanged(state(['done', 'queued']));
    expect(timers[0]!.cancelled).toBe(true);
    expect(windows).toHaveLength(1);
    keeper.queueChanged(state(['done', 'done']));
    timers[1]!.callback();
    expect(windows[0]!.destroyed).toBe(true);
    expect(keeper.current).toBeNull();
  });

  it('fails the running job when it dies, and comes back after a delay', () => {
    const { keeper, windows, timers, lost } = setUp();
    keeper.queueChanged(state(['running', 'queued']));
    windows[0]!.emit('render-process-gone');
    expect(lost()).toBe(1);
    expect(windows[0]!.destroyed).toBe(true);
    // The failed job ended; the waiting one gets a new window once the delay is over.
    keeper.queueChanged(state(['failed', 'queued']));
    expect(windows).toHaveLength(1);
    const restart = timers.find((timer) => timer.ms === RENDER_WINDOW_RESTART_MS)!;
    restart.callback();
    expect(windows).toHaveLength(2);
  });

  it('waits longer each time, then fails the waiting job instead of looping', () => {
    const { keeper, windows, timers, lost, gaveUp } = setUp();
    keeper.queueChanged(state(['queued']));
    const delays: number[] = [];
    for (let i = 0; i < RENDER_WINDOW_MAX_RESTARTS - 1; i++) {
      windows.at(-1)!.destroy();
      const timer = timers.at(-1)!;
      delays.push(timer.ms);
      // Nothing comes back before the delay, however the queue changes.
      keeper.queueChanged(state(['queued']));
      expect(windows).toHaveLength(i + 1);
      timer.callback();
      expect(windows).toHaveLength(i + 2);
    }
    expect(delays).toEqual([RENDER_WINDOW_RESTART_MS, 2 * RENDER_WINDOW_RESTART_MS]);
    windows.at(-1)!.destroy();
    expect(gaveUp()).toBe(1);
    expect(lost()).toBe(0);
    expect(windows).toHaveLength(RENDER_WINDOW_MAX_RESTARTS);
    // The job failed: the next one starts afresh, at once.
    keeper.queueChanged(state(['failed', 'queued']));
    expect(windows).toHaveLength(RENDER_WINDOW_MAX_RESTARTS + 1);
  });

  it('forgets the losses once a job is done', () => {
    const { keeper, windows, timers, gaveUp } = setUp();
    keeper.queueChanged(state(['queued']));
    windows[0]!.destroy();
    timers.at(-1)!.callback();
    keeper.queueChanged(state(['running']));
    keeper.queueChanged(state(['done', 'queued']));
    windows[1]!.destroy();
    // Counted from one again: the first delay.
    expect(timers.at(-1)!.ms).toBe(RENDER_WINDOW_RESTART_MS);
    expect(gaveUp()).toBe(0);
  });

  it('that cannot be made keeps nobody from hearing of the queue; who asks for work is told', () => {
    const { keeper, windows, system, warnings } = setUp();
    system.broken = true;
    keeper.queueChanged(state(['queued']));
    expect(() => keeper.wake()).toThrow('no window');
    keeper.queueChanged(state(['queued', 'queued']));
    expect(warnings).toEqual(['The render window could not be made.']);
    system.broken = false;
    keeper.wake();
    keeper.wake();
    expect(windows).toHaveLength(1);
  });

  it('that cannot be made again after its delay is only logged', () => {
    const { keeper, windows, timers, system, warnings } = setUp();
    keeper.queueChanged(state(['queued']));
    system.broken = true;
    windows[0]!.destroy();
    keeper.wake();
    expect(warnings).toEqual([]);
    timers[0]!.callback();
    expect(warnings).toHaveLength(1);
  });

  it('is not made by a wake while nothing is due', () => {
    const { keeper, windows } = setUp();
    keeper.queueChanged(state(['queued'], true));
    keeper.wake();
    expect(windows).toHaveLength(0);
  });

  it('closes at once when asked, without failing anything', () => {
    const { keeper, windows, lost } = setUp();
    keeper.queueChanged(state(['running']));
    keeper.close();
    expect(windows[0]!.destroyed).toBe(true);
    expect(lost()).toBe(0);
  });
});
