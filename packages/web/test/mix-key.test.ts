import { describe, expect, it } from 'vitest';
import { mixKey } from '../src/export/audio/mix-key.ts';
import type { MixPlan } from '../src/export/audio/mix-types.ts';

function plan(overrides: Partial<MixPlan> = {}): MixPlan {
  return {
    durationMs: 10_000,
    music: [],
    sounds: [{ at: 100, sample: 'ord://hit', level: { base: 1, curves: [] } }] as never,
    master: [],
    whooshes: [],
    media: [],
    ...overrides,
  } as MixPlan;
}

describe('the key of a mix', () => {
  it('is the same for the same plan, and a hex digest', async () => {
    const first = await mixKey(plan());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await mixKey(plan())).toBe(first);
  });

  it('changes with what sounds: a cue moved, a sample changed, the length', async () => {
    const base = await mixKey(plan());
    const moved = plan({
      sounds: [{ at: 101, sample: 'ord://hit', level: { base: 1, curves: [] } }] as never,
    });
    const other = plan({
      sounds: [{ at: 100, sample: 'ord://other', level: { base: 1, curves: [] } }] as never,
    });
    expect(await mixKey(moved)).not.toBe(base);
    expect(await mixKey(other)).not.toBe(base);
    expect(await mixKey(plan({ durationMs: 10_001 }))).not.toBe(base);
  });
});
