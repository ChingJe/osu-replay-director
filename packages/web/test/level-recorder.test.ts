import { describe, expect, it } from 'vitest';
import { LevelRecorder } from '../src/audio/capture/level-recorder.ts';

describe('LevelRecorder', () => {
  it('gives the RMS and peak per 10 ms from blocks that do not line up with them', () => {
    const recorder = new LevelRecorder(48_000);
    const left = new Float32Array(1000).fill(0.5);
    const right = new Float32Array(1000);
    right[700] = -1;
    // 128-frame blocks, and 480 frames to the 10 ms.
    for (let at = 0; at < 1000; at += 128) {
      recorder.push(left.subarray(at, at + 128), right.subarray(at, at + 128));
    }
    const { rms, peak } = recorder.result();
    expect(rms).toHaveLength(2);
    expect(rms[0]).toBeCloseTo(Math.sqrt(0.25 / 2), 6);
    expect(peak).toEqual([0.5, 1]);
  });
});
