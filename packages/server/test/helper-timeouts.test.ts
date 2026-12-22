import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  batchTimeoutMs,
  cancelGraceMs,
  ppTimeoutMs,
  readIndexTimeoutMs,
  requestTimeoutMs,
  shutdownGraceMs,
} from '../src/helper/timeouts.ts';

describe('helper timeouts', () => {
  it('uses the defaults when nothing is set', () => {
    expect(requestTimeoutMs({})).toBe(30_000);
    expect(readIndexTimeoutMs({})).toBe(180_000);
    expect(cancelGraceMs({})).toBe(5_000);
    expect(shutdownGraceMs({})).toBe(2_000);
  });

  it('takes the values that are set', () => {
    expect(requestTimeoutMs({ timeoutMs: 100 })).toBe(100);
    expect(readIndexTimeoutMs({ readIndexTimeoutMs: 200 })).toBe(200);
    expect(cancelGraceMs({ cancelGraceMs: 300 })).toBe(300);
    expect(shutdownGraceMs({ shutdownGraceMs: 400 })).toBe(400);
  });

  it('gives a batch more time for every item', () => {
    expect(batchTimeoutMs({}, 0)).toBe(90_000);
    expect(batchTimeoutMs({}, 10)).toBe(90_000 + 10 * 2_000);
    expect(batchTimeoutMs({ ppBatchTimeoutMs: 1_000, ppItemTimeoutMs: 5 }, 4)).toBe(1_020);
  });

  it('waits for a batch longer than the helper works on one item', () => {
    // The helper gives up on a single item by its own clock; were the request over first, the
    // other items of the batch would be lost with it.
    const source = readFileSync(
      new URL('../../../helpers/ord-helper/src/OrdHelper/Methods/PpBatch.cs', import.meta.url),
      'utf8',
    );
    const limit = /ItemTimeLimit\b.*= TimeSpan\.FromSeconds\((\d+)\);/.exec(source)?.[1];
    expect(Number(limit)).toBeGreaterThan(0);
    expect(batchTimeoutMs({}, 1)).toBeGreaterThanOrEqual(Number(limit) * 1_000 + 10_000);
  });

  it('grows the time of a pp request with the square of the objects', () => {
    expect(ppTimeoutMs({}, 10_000)).toBe(300_000 + 10_000 * 10_000 * 0.0015);
    expect(ppTimeoutMs({ ppTimeoutMs: 10, ppObjectSquaredTimeoutMs: 2 }, 3)).toBe(28);
  });

  it('allows an unknown size the long time', () => {
    for (const count of [undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(ppTimeoutMs({}, count)).toBe(30 * 60_000);
    }
    // The longer of the two when the base is already above it.
    expect(ppTimeoutMs({ ppTimeoutMs: 3_600_000, ppUnknownSizeTimeoutMs: 1_000 }, undefined)).toBe(
      3_600_000,
    );
  });

  it('never asks for more than a day', () => {
    expect(ppTimeoutMs({}, 1_000_000)).toBe(24 * 60 * 60_000);
  });
});
