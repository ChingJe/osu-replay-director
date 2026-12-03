import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_NOTE_CHARS, describeError, jobNote } from '../src/export/job-note.ts';

const calls = vi.hoisted(() => ({ list: [] as unknown[], fail: false }));

vi.mock('../src/ipc.ts', () => ({
  call: async (channel: string, request: unknown) => {
    calls.list.push([channel, request]);
    if (calls.fail) throw new Error('the bridge is gone');
    return null;
  },
}));

beforeEach(() => {
  calls.list = [];
  calls.fail = false;
});

describe('jobNote', () => {
  it('sends the line with the job id', () => {
    jobNote('job-1')('loaded: 10 frames');
    expect(calls.list).toEqual([
      ['exportWorker.note', { id: 'job-1', message: 'loaded: 10 frames' }],
    ]);
  });

  it('cuts a line the main process would refuse', () => {
    jobNote('job-1')('x'.repeat(MAX_NOTE_CHARS + 100));
    expect((calls.list[0] as [string, { message: string }])[1].message).toHaveLength(
      MAX_NOTE_CHARS,
    );
  });

  it('never fails the job when the line cannot be written', async () => {
    calls.fail = true;
    expect(() => jobNote('job-1')('x')).not.toThrow();
    // The rejected call is caught: no unhandled rejection reaches the test run.
    await Promise.resolve();
  });
});

describe('describeError', () => {
  it('gives the name and message of an error, without its stack', () => {
    const error = new TypeError('bad value');
    expect(describeError(error)).toBe('TypeError: bad value');
    expect(describeError('plain')).toBe('plain');
  });
});
