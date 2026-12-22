import { describe, expect, it } from 'vitest';
import {
  loudnessMemory,
  measureOfStored,
  storedOf,
} from '../src/studio/preview/loudness-memory.ts';
import type { StoredLoudness } from '../src/project/project.ts';

const KEY = 'e'.repeat(64);

function holder(loudness: StoredLoudness | null) {
  const state = {
    project: { loudness },
    saved: [] as StoredLoudness[],
    setLoudness(next: StoredLoudness) {
      state.saved.push(next);
      state.project = { loudness: next };
    },
  };
  return state;
}

describe('the loudness a project file holds', () => {
  it('is the measure of a mix, and silence is -Infinity', () => {
    expect(measureOfStored({ key: KEY, lufs: -16, peak: 0.4 })).toEqual({
      integratedLufs: -16,
      samplePeak: 0.4,
    });
    expect(measureOfStored({ key: KEY, lufs: null, peak: 0 }).integratedLufs).toBe(
      Number.NEGATIVE_INFINITY,
    );
    expect(storedOf(KEY, { integratedLufs: Number.NEGATIVE_INFINITY, samplePeak: 0 })).toEqual({
      key: KEY,
      lufs: null,
      peak: 0,
    });
  });
});

describe('the memory of a project’s loudness', () => {
  it('has the last measure kept in the session as the one applied, whatever the file holds', () => {
    const memory = loudnessMemory(holder({ key: KEY, lufs: -25.3, peak: 0.05 }));
    expect(memory.applied).toBeNull();
    memory.keep('f'.repeat(64), { integratedLufs: -4.1, samplePeak: 0.5 });
    expect(memory.applied).toEqual({ integratedLufs: -4.1, samplePeak: 0.5 });
  });

  it('has the file’s measure in its cache by the key, and as the measure to start with', () => {
    const memory = loudnessMemory(holder({ key: KEY, lufs: -16, peak: 0.4 }));
    expect(memory.cache.get(KEY)).toEqual({ integratedLufs: -16, samplePeak: 0.4 });
    expect(memory.provisional).toEqual({ integratedLufs: -16, samplePeak: 0.4 });
  });

  it('has nothing for a project with no measure yet', () => {
    const memory = loudnessMemory(holder(null));
    expect(memory.provisional).toBeNull();
    expect(memory.cache.count).toBe(0);
  });

  it('keeps a new measure to the file once, not again for the same one', () => {
    const state = holder(null);
    const memory = loudnessMemory(state);
    memory.keep(KEY, { integratedLufs: -20, samplePeak: 0.3 });
    memory.keep(KEY, { integratedLufs: -20, samplePeak: 0.3 });
    expect(state.saved).toEqual([{ key: KEY, lufs: -20, peak: 0.3 }]);
    memory.keep('f'.repeat(64), { integratedLufs: -20, samplePeak: 0.3 });
    expect(state.saved).toHaveLength(2);
    expect(memory.provisional).toEqual({ integratedLufs: -20, samplePeak: 0.3 });
  });

  it('does not reach the file while a skin the sound is made of cannot be read', () => {
    const file = holder({ key: KEY, lufs: -25.3, peak: 0.05 });
    let whole = false;
    const memory = loudnessMemory(file, () => whole);
    const measure = { integratedLufs: -12, samplePeak: 0.9 };
    memory.keep('f'.repeat(64), measure);
    expect(memory.applied).toBe(measure);
    expect(file.saved).toEqual([]);
    whole = true;
    memory.keep('f'.repeat(64), measure);
    expect(file.saved).toHaveLength(1);
  });
});
