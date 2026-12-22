/** What the taskbar button, its flashing and the wake lock are for each state of the queue. */
import { describe, expect, it } from 'vitest';
import type { ExportQueueItem, ExportQueueState, ExportState } from '@ord/core';
import { QueueAttention } from '../src/export/queue-attention.ts';
import type { QueueSignals } from '../src/export/queue-attention.ts';

/** The queue written as `a:done b:running`, with `paused` at the end when it is. */
function queue(text: string): ExportQueueState {
  const words = text.split(' ').filter(Boolean);
  return {
    items: words
      .filter((word) => word !== 'paused')
      .map((word) => {
        const [id, state] = word.split(':');
        return { id, title: id, state: state as ExportState, error: null, progress: null };
      }) as unknown as ExportQueueItem[],
    paused: words.includes('paused'),
  };
}

const ALL_ON = { taskbarProgress: true, flashWhenFinished: true, keepAwake: true };

function follow(attention: QueueAttention, ...states: string[]): QueueSignals {
  for (const state of states) attention.queueChanged(queue(state));
  return attention.signals();
}

const bar = (
  mode: NonNullable<QueueSignals['taskbar']>['mode'],
  share: number,
): QueueSignals['taskbar'] => ({ mode, share });

const START = 'a:queued b:queued';

describe('the export queue seen from outside, the application behind another window', () => {
  const cases: [string, string[], QueueSignals][] = [
    ['nothing queued', [''], { taskbar: null, flashes: 0, keepAwake: false }],
    [
      'exports of an earlier run only',
      ['a:done b:failed'],
      { taskbar: null, flashes: 0, keepAwake: false },
    ],
    ['waiting', [START], { taskbar: bar('normal', 0), flashes: 0, keepAwake: false }],
    [
      'waiting in a paused queue',
      [`${START} paused`],
      { taskbar: bar('paused', 0), flashes: 0, keepAwake: false },
    ],
    [
      'running',
      [START, 'a:running b:queued'],
      { taskbar: bar('normal', 0), flashes: 0, keepAwake: true },
    ],
    [
      'running on after the queue was paused',
      [START, 'a:running b:queued paused'],
      { taskbar: bar('paused', 0), flashes: 0, keepAwake: true },
    ],
    [
      'paused, the running one ended',
      [START, 'a:running b:queued', 'a:done b:queued paused'],
      { taskbar: bar('paused', 0.5), flashes: 0, keepAwake: false },
    ],
    [
      'being cancelled',
      [START, 'a:cancelling b:queued'],
      { taskbar: bar('normal', 0), flashes: 0, keepAwake: false },
    ],
    [
      'one done, one running',
      [START, 'a:running b:queued', 'a:done b:running'],
      { taskbar: bar('normal', 0.5), flashes: 0, keepAwake: true },
    ],
    [
      'one failed, one running',
      [START, 'a:running b:queued', 'a:failed b:running'],
      { taskbar: bar('error', 0.5), flashes: 1, keepAwake: true },
    ],
    [
      'one failed, paused',
      [START, 'a:running b:queued', 'a:failed b:queued paused'],
      { taskbar: bar('error', 0.5), flashes: 1, keepAwake: false },
    ],
    [
      'all done',
      [START, 'a:running b:queued', 'a:done b:running', 'a:done b:done'],
      { taskbar: null, flashes: 1, keepAwake: false },
    ],
    [
      'all ended, the last one failed',
      [START, 'a:done b:running', 'a:done b:failed'],
      { taskbar: bar('error', 1), flashes: 1, keepAwake: false },
    ],
    [
      'all ended, an earlier one failed',
      [START, 'a:running b:queued', 'a:failed b:running', 'a:failed b:done'],
      { taskbar: bar('error', 1), flashes: 2, keepAwake: false },
    ],
    [
      'the last one cancelled',
      ['a:running', 'a:cancelling', 'a:cancelled'],
      { taskbar: null, flashes: 0, keepAwake: false },
    ],
  ];

  it.each(cases)('%s', (_name, states, expected) => {
    expect(follow(new QueueAttention(false), ...states)).toEqual(expected);
  });

  it('shows nothing red and does not flash while the application is in front', () => {
    for (const [, states, expected] of cases) {
      const signals = follow(new QueueAttention(true), ...states);
      expect(signals.flashes).toBe(0);
      expect(signals.taskbar?.mode).not.toBe('error');
      expect(signals.keepAwake).toBe(expected.keepAwake);
    }
  });

  it('ends the red bar and the flashing when the application comes to the front', () => {
    const attention = new QueueAttention(false);
    follow(attention, START, 'a:running b:queued', 'a:failed b:running');
    attention.setFront(true);
    expect(attention.signals()).toEqual({
      taskbar: bar('normal', 0.5),
      flashes: 0,
      keepAwake: true,
    });
    attention.setFront(false);
    expect(attention.signals().taskbar).toEqual(bar('normal', 0.5));
    expect(follow(attention, 'a:failed b:done')).toEqual({
      taskbar: null,
      flashes: 1,
      keepAwake: false,
    });
  });

  it('follows the frames of the export that runs', () => {
    const attention = new QueueAttention(false);
    follow(attention, START, 'a:done b:running');
    attention.progressed('b', {
      phase: 'video',
      frame: 30,
      frames: 60,
      renderFps: null,
      etaSeconds: null,
    });
    expect(attention.signals().taskbar).toEqual(bar('normal', 0.75));
  });

  it('leaves out what is turned off, at once', () => {
    const attention = new QueueAttention(false);
    const on = follow(attention, START, 'a:running b:queued', 'a:failed b:running');
    attention.setNotices({ ...ALL_ON, taskbarProgress: false });
    expect(attention.signals()).toEqual({ ...on, taskbar: null });
    attention.setNotices({ ...ALL_ON, flashWhenFinished: false });
    expect(attention.signals()).toEqual({ ...on, flashes: 0 });
    attention.setNotices({ ...ALL_ON, keepAwake: false });
    expect(attention.signals()).toEqual({ ...on, keepAwake: false });
    attention.setNotices(ALL_ON);
    expect(attention.signals()).toEqual(on);
  });
});
