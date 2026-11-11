import { describe, expect, it } from 'vitest';
import { opusPacketSamples } from '../src/media/opus.ts';

describe('the length of an Opus packet', () => {
  it('is the frame size of its configuration times the frames it holds', () => {
    // Configurations 0 to 11 are SILK (10, 20, 40, 60 ms for each of three bandwidths), 12 to 15 hybrid
    // (10 and 20 ms for two bandwidths) and 16 to 31 CELT (2.5, 5, 10, 20 ms for four bandwidths).
    const byConfig = [480, 960, 1920, 2880, 480, 960, 1920, 2880, 480, 960, 1920, 2880];
    byConfig.push(480, 960, 480, 960, 120, 240, 480, 960, 120, 240, 480, 960);
    byConfig.push(120, 240, 480, 960, 120, 240, 480, 960);
    expect(byConfig).toHaveLength(32);
    byConfig.forEach((samples, config) => {
      expect(opusPacketSamples(config << 3, 0), `config ${config}`).toBe(samples);
    });
  });

  it('counts the frames: one, two (equal or not) or as many as the second byte says', () => {
    const celt20 = 31 << 3;
    expect(opusPacketSamples(celt20 | 1, 0)).toBe(1920);
    expect(opusPacketSamples(celt20 | 2, 0)).toBe(1920);
    expect(opusPacketSamples(celt20 | 3, 0x45)).toBe(960 * 5);
    // The frame-count byte's top bits are flags (VBR, padding): only the low six are the count.
    expect(opusPacketSamples(celt20 | 3, 0xc3)).toBe(960 * 3);
  });
});
