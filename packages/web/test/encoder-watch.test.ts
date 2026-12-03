import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { untilTurns } from '../../../test-support/timing.ts';
import {
  BACKLOG_FRAMES,
  ENCODER_STALL_MS,
  EncoderStalledError,
  EncoderWatch,
} from '../src/export/encode/encoder-watch.ts';
import {
  encodeWithFallback,
  firstAcceleration,
  hardwareChoiceOf,
} from '../src/export/encode/hardware-fallback.ts';
import type { Acceleration } from '../src/export/encode/codecs.ts';

// Only the timers the watch uses are faked; `untilTurns` needs the real `setImmediate`.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** What a promise settled with, once it has. */
function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  promise.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error: unknown) => Object.assign(state, { settled: true, error }),
  );
  return state;
}

describe('EncoderWatch', () => {
  it('gives the encoder 10 seconds', () => {
    expect(ENCODER_STALL_MS).toBe(10_000);
  });

  it('ends a wait with EncoderStalledError after the time without a sign of life', async () => {
    const watch = new EncoderWatch({});
    const wait = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 1);
    expect(wait.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(wait.error).toBeInstanceOf(EncoderStalledError);
    expect(wait.error).toMatchObject({ hardware: true, code: 'ENCODER_UNAVAILABLE' });
  });

  it('ends a wait at the next sign of life, and a later wait starts its time over', async () => {
    const watch = new EncoderWatch({});
    const first = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(9000);
    watch.touch();
    await untilTurns(() => first.settled);
    expect(first.error).toBeUndefined();
    const second = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(9000);
    expect(second.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(second.error).toBeInstanceOf(EncoderStalledError);
  });

  it('keeps a guarded wait alive while signs of life keep coming, and ends it when they stop', async () => {
    const watch = new EncoderWatch({});
    let finish: () => void = () => {};
    const slow = track(
      watch.guard(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
        true,
      ),
    );
    for (let second = 0; second < 30; second++) {
      await vi.advanceTimersByTimeAsync(1000);
      // A sign every 6 seconds: more than 10 seconds pass in all, never 10 without one.
      if (second % 6 === 5) watch.touch();
    }
    expect(slow.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS);
    expect(slow.error).toBeInstanceOf(EncoderStalledError);
    finish();
  });

  it('starts a wait over when the time passed late: the computer was suspended, not the encoder quiet', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    const watch = new EncoderWatch({});
    const wait = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(3000);
    // The clock jumps a minute (a suspend) and the timer fires at its time after the resume.
    vi.setSystemTime(Date.now() + 60_000);
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 3000);
    expect(wait.settled).toBe(false);
    // The quiet period began again at the resume: another 10 seconds without output end it.
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 1);
    expect(wait.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(wait.error).toBeInstanceOf(EncoderStalledError);
  });

  it('counts a backlog only from 16 frames without output, and a chunk out starts it over', async () => {
    const stalls: EncoderStalledError[] = [];
    const watch = new EncoderWatch({ hardware: true, onBacklogStall: (e) => stalls.push(e) });
    watch.backlog(BACKLOG_FRAMES - 1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stalls).toEqual([]);
    watch.backlog(BACKLOG_FRAMES);
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 1);
    // An output is a sign of life.
    watch.touch();
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 1);
    expect(stalls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(stalls).toHaveLength(1);
    expect(stalls[0]).toMatchObject({ hardware: true });
    // Below the limit again, nothing is counted; stopping ends it too.
    watch.backlog(BACKLOG_FRAMES);
    watch.backlog(0);
    watch.backlog(BACKLOG_FRAMES);
    watch.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stalls).toHaveLength(1);
  });

  it('does not take a wake (a cancel) for a sign of output', async () => {
    const watch = new EncoderWatch({});
    const wait = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(9000);
    watch.wake();
    await untilTurns(() => wait.settled);
    expect(wait.error).toBeUndefined();
    // Another wait started now has its full time, as every wait does.
    const next = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS);
    expect(next.error).toBeInstanceOf(EncoderStalledError);
  });

  it('passes the result or the failure of the work through', async () => {
    const watch = new EncoderWatch({});
    expect(await watch.guard(Promise.resolve(7), true)).toBe(7);
    await expect(watch.guard(Promise.reject(new Error('boom')), true)).rejects.toThrow('boom');
    // Nothing is left that could fire later.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says the stalled encoder was not the hardware one when it was not', async () => {
    const watch = new EncoderWatch({});
    const wait = track(watch.nextSign(false));
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS);
    expect(wait.error).toMatchObject({ hardware: false });
    expect((wait.error as Error).message).toContain('Settings → Video export');
  });

  it('calls onWait about once a second during a wait, and not after it', async () => {
    const onWait = vi.fn();
    const watch = new EncoderWatch({ onWait });
    const wait = track(watch.nextSign(true));
    await vi.advanceTimersByTimeAsync(3500);
    expect(onWait).toHaveBeenCalledTimes(3);
    watch.touch();
    await untilTurns(() => wait.settled);
    await vi.advanceTimersByTimeAsync(5000);
    expect(onWait).toHaveBeenCalledTimes(3);
  });
});

describe('encodeWithFallback', () => {
  const hardwareStall = () => new EncoderStalledError(true, ENCODER_STALL_MS);

  function run(
    choice: 'auto' | 'software',
    behave: (acceleration: Acceleration, attempt: number) => Promise<void>,
    beforeRetry: () => Promise<void> = async () => {},
  ) {
    const accelerations: Acceleration[] = [];
    const retried = vi.fn(beforeRetry);
    const result = encodeWithFallback({
      choice,
      attempt: (acceleration) => {
        accelerations.push(acceleration);
        return behave(acceleration, accelerations.length);
      },
      beforeRetry: retried,
    });
    return { result, accelerations, retried };
  }

  it('starts with the browser’s choice, or with software when the user chose it', () => {
    expect(firstAcceleration('auto')).toBe('no-preference');
    expect(firstAcceleration('software')).toBe('prefer-software');
  });

  it('takes the choice from the job’s encoder: software only, else auto', () => {
    expect(hardwareChoiceOf({ kind: 'webcodecs', codec: 'h264', hardware: 'software' })).toBe(
      'software',
    );
    expect(hardwareChoiceOf({ kind: 'webcodecs', codec: 'h264', hardware: 'auto' })).toBe('auto');
    // A job saved before the choice existed.
    expect(hardwareChoiceOf({ kind: 'webcodecs', codec: 'av1' })).toBe('auto');
    expect(hardwareChoiceOf({ kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 256_000 })).toBe(
      'auto',
    );
  });

  it('does one attempt when it works', async () => {
    const { result, accelerations, retried } = run('auto', async () => {});
    await result;
    expect(accelerations).toEqual(['no-preference']);
    expect(retried).not.toHaveBeenCalled();
  });

  it('retries in software, after beforeRetry, when the hardware attempt stalled', async () => {
    const order: string[] = [];
    const { result, accelerations } = run(
      'auto',
      async (_acceleration, attempt) => {
        order.push(`attempt ${attempt}`);
        if (attempt === 1) throw hardwareStall();
      },
      async () => {
        order.push('before retry');
      },
    );
    await result;
    expect(accelerations).toEqual(['no-preference', 'prefer-software']);
    expect(order).toEqual(['attempt 1', 'before retry', 'attempt 2']);
  });

  it('fails when the software attempt stalls too, without a third attempt', async () => {
    const { result, accelerations } = run('auto', async (acceleration) => {
      throw new EncoderStalledError(acceleration !== 'prefer-software', ENCODER_STALL_MS);
    });
    await expect(result).rejects.toMatchObject({ hardware: false });
    expect(accelerations).toEqual(['no-preference', 'prefer-software']);
  });

  it('never retries when the user chose software', async () => {
    const { result, accelerations, retried } = run('software', async () => {
      throw new EncoderStalledError(false, ENCODER_STALL_MS);
    });
    await expect(result).rejects.toBeInstanceOf(EncoderStalledError);
    expect(accelerations).toEqual(['prefer-software']);
    expect(retried).not.toHaveBeenCalled();
  });

  it('does not retry any other failure, nor a stall that was not the hardware encoder’s', async () => {
    const other = run('auto', async () => {
      throw new Error('the disk is full');
    });
    await expect(other.result).rejects.toThrow('the disk is full');
    const audio = run('auto', async () => {
      throw new EncoderStalledError(false, ENCODER_STALL_MS);
    });
    await expect(audio.result).rejects.toBeInstanceOf(EncoderStalledError);
    expect(other.accelerations).toEqual(['no-preference']);
    expect(audio.accelerations).toEqual(['no-preference']);
  });

  it('does not retry when beforeRetry fails (a cancel), and gives its error', async () => {
    const { result, accelerations } = run(
      'auto',
      async () => {
        throw hardwareStall();
      },
      async () => {
        throw new Error('The export was cancelled.');
      },
    );
    await expect(result).rejects.toThrow('cancelled');
    expect(accelerations).toEqual(['no-preference']);
  });
});
