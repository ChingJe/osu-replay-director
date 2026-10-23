/**
 * The render window's rights and life: which channels it may call, and that it exists while the
 * export queue has work, goes a minute after, and fails the running job when it dies with it.
 */
import { describe, expect, it } from 'vitest';
import type { ExportQueueItem, ExportQueueState } from '@ord/core';
import {
  RENDER_WINDOW_IDLE_MS,
  RenderWindowKeeper,
  isRenderWindowChannel,
  isWorkerChannel,
  queueHasWork,
} from '../src/render-window-keeper.ts';
import type { RenderWindowLike } from '../src/render-window-keeper.ts';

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
  let lost = 0;
  const keeper = new RenderWindowKeeper<FakeWindow>({
    create: () => {
      const window = new FakeWindow();
      windows.push(window);
      return window;
    },
    lost: () => {
      lost++;
    },
    setTimer: (callback, ms) => {
      const timer = { callback, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  return { keeper, windows, timers, lost: () => lost };
}

describe('the render window', () => {
  it('may call its own channels and the reads an export needs, nothing else', () => {
    for (const channel of [
      'exportWorker.next',
      'exportWorker.writeFrames',
      'app.info',
      'library.listBeatmapSets',
      'library.beatmapSetManifest',
      'library.listReplays',
      'pp.play',
      'osuApi.user',
      'osuApi.avatar',
    ]) {
      expect(isRenderWindowChannel(channel)).toBe(true);
    }
    for (const channel of [
      'library.import',
      'library.delete',
      'library.move',
      'export.enqueue',
      'export.cancel',
      'osuApi.connect',
      'osuApi.downloadReplay',
      'dialog.pickFolder',
      'shell.openFolder',
      'window.setFullScreen',
      42,
    ]) {
      expect(isRenderWindowChannel(channel)).toBe(false);
    }
    expect(isWorkerChannel('exportWorker.finish')).toBe(true);
    expect(isWorkerChannel('export.queue')).toBe(false);
  });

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

  it('fails the running job when it dies, and comes back for jobs that wait', () => {
    const { keeper, windows, lost } = setUp();
    keeper.queueChanged(state(['running', 'queued']));
    windows[0]!.webContents.on('render-process-gone', () => {});
    windows[0]!.emit('render-process-gone');
    expect(lost()).toBe(1);
    expect(windows[0]!.destroyed).toBe(true);
    // The failed job ended; the waiting one gets a new window.
    keeper.queueChanged(state(['failed', 'queued']));
    expect(windows).toHaveLength(2);
    // Closed while nothing runs but a job waits: made again at once, nothing failed.
    windows[1]!.destroy();
    expect(lost()).toBe(1);
    expect(windows).toHaveLength(3);
  });

  it('closes at once when asked, without failing anything', () => {
    const { keeper, windows, lost } = setUp();
    keeper.queueChanged(state(['running']));
    keeper.close();
    expect(windows[0]!.destroyed).toBe(true);
    expect(lost()).toBe(0);
  });
});
