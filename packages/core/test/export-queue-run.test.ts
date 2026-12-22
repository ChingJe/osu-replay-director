import { describe, expect, it } from 'vitest';
import type { ExportProgress, ExportQueueItem, ExportState } from '../src/index.ts';
import {
  EMPTY_RUN,
  endedSince,
  followRun,
  progressShare,
  runIsOver,
  runShare,
  withRunProgress,
} from '../src/export/queue-run.ts';
import type { QueueRun } from '../src/export/queue-run.ts';

const at = (frame: number, phase: ExportProgress['phase'] = 'video'): ExportProgress => ({
  phase,
  frame,
  frames: 100,
  renderFps: null,
  etaSeconds: null,
});

function item(id: string, state: ExportState, progress: ExportProgress | null = null) {
  return { id, state, title: id, error: null, progress } as ExportQueueItem;
}

/** The run after the queue went through `states`, each written as `a:queued b:running`. */
function after(...states: string[]): QueueRun {
  return states.reduce(
    (run, state) =>
      followRun(
        run,
        state
          .split(' ')
          .filter(Boolean)
          .map((entry) => {
            const [id, name] = entry.split(':');
            return item(id!, name as ExportState);
          }),
      ),
    EMPTY_RUN,
  );
}

const states = (run: QueueRun): string[] => run.map((entry) => `${entry.id}:${entry.state}`);

describe('a run of the export queue', () => {
  it('begins with what waits, not with what ended before it', () => {
    expect(states(after('old:done a:queued b:queued'))).toEqual(['a:queued', 'b:queued']);
    expect(after('old:done older:failed')).toEqual([]);
  });

  it('takes in what is queued while it goes on', () => {
    expect(states(after('a:running', 'a:running b:queued', 'a:done b:running'))).toEqual([
      'a:done',
      'b:running',
    ]);
  });

  it('is over when nothing waits or runs, and the next export begins another', () => {
    const over = after('a:running b:queued', 'a:done b:running', 'a:done b:failed');
    expect(runIsOver(over)).toBe(true);
    expect(states(followRun(over, [item('a', 'done'), item('b', 'failed')]))).toEqual([
      'a:done',
      'b:failed',
    ]);
    const next = followRun(over, [item('a', 'done'), item('c', 'queued')]);
    expect(states(next)).toEqual(['c:queued']);
    expect(runIsOver(next)).toBe(false);
  });

  it('still counts what was cleared from the list', () => {
    const cleared = after('a:running b:queued', 'a:done b:running', 'b:running');
    expect(states(cleared)).toEqual(['a:done', 'b:running']);
    expect(runShare(cleared)).toBe(0.5);
  });

  it('knows what ended between two moments, and not what was cancelled', () => {
    const before = after('a:running b:queued c:queued');
    const ended = followRun(before, [
      item('a', 'done'),
      item('b', 'failed'),
      item('c', 'cancelled'),
    ]);
    expect(endedSince(before, ended).map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(endedSince(ended, ended)).toEqual([]);
  });
});

describe('how far a run is', () => {
  it('counts every ended export as one and the running one by its frames', () => {
    const run = after('a:running b:queued c:queued d:queued', 'a:done b:failed c:running d:queued');
    expect(runShare(run)).toBe(0.5);
    expect(runShare(withRunProgress(run, 'c', at(50)))).toBe(0.625);
    expect(runShare(after('a:running', 'a:cancelled'))).toBe(1);
  });

  it('is at the start before any frame, and for no export at all', () => {
    expect(runShare(EMPTY_RUN)).toBe(0);
    expect(runShare(withRunProgress(after('a:running'), 'a', at(0, 'audio')))).toBe(0);
    expect(progressShare({ ...at(0), frames: 0 })).toBe(0);
    expect(progressShare(at(100, 'finishing'))).toBe(1);
    expect(progressShare(null)).toBe(0);
  });
});
