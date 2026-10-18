import { describe, expect, test } from 'vitest';
import { allSounds, encodeWav, hitSound, SAMPLE_RATE, type Sound } from '../src/audio.ts';
import { textShape } from '../src/glyphs.ts';
import { decodePng, encodePng, pngSize } from '../src/png.ts';
import { disc, hex, Mask, ring, Surface } from '../src/raster.ts';

describe('png', () => {
  test('round-trips pixels through every filter type', () => {
    const width = 37;
    const height = 23;
    const rgba = new Uint8Array(width * height * 4);
    let s = 7;
    for (let i = 0; i < rgba.length; i++) {
      s = (s * 48271) % 2147483647;
      // A mix of smooth gradients and noise, so that different rows pick different filters.
      rgba[i] = i % 3 === 0 ? s & 255 : (i >> 2) & 255;
    }
    const bytes = encodePng(width, height, rgba);
    expect(pngSize(bytes)).toEqual({ width, height });
    const decoded = decodePng(bytes);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(Buffer.from(decoded.rgba).equals(Buffer.from(rgba))).toBe(true);
    expect(Buffer.from(encodePng(width, height, rgba)).equals(Buffer.from(bytes))).toBe(true);
  });

  test('rejects corrupted files', () => {
    const bytes = encodePng(2, 2, new Uint8Array(16).fill(200));
    bytes[bytes.length - 20]! ^= 0xff;
    expect(() => decodePng(bytes)).toThrow();
  });
});

describe('raster', () => {
  test('a disc covers the expected area with anti-aliased edges', () => {
    const mask = Mask.fromSdf(64, 64, disc(32, 32, 20));
    const area = mask.data.reduce((a, v) => a + v, 0);
    expect(area).toBeCloseTo(Math.PI * 400, -1);
    expect(mask.data[32 * 64 + 32]).toBe(1);
    expect(mask.data[0]).toBe(0);
  });

  test('blurring keeps the total coverage away from the borders', () => {
    const mask = Mask.fromSdf(80, 80, disc(40, 40, 10));
    const before = mask.data.reduce((a, v) => a + v, 0);
    const after = mask.blurred(4).data.reduce((a, v) => a + v, 0);
    expect(after).toBeCloseTo(before, 1);
  });

  test('converts premultiplied colour to straight 8-bit RGBA', () => {
    const s = new Surface(8, 8);
    s.fill(ring(4, 4, 2, 2), hex('#ff8000'), { alpha: 0.5 });
    const rgba = s.toRgba8();
    const i = (4 * 8 + 6) * 4;
    expect([rgba[i], rgba[i + 1], rgba[i + 2]]).toEqual([255, 128, 0]);
    expect(rgba[i + 3]).toBeGreaterThan(100);
    expect(rgba[3]).toBe(0);
  });

  test('text shapes are drawn for every supported character', () => {
    for (const text of ['0123456789', ',.%x', 'ACDEGIKLMNOPRSY']) {
      const shape = textShape(text, { height: 40, pen: 4, gap: 4, x: 0, y: 0 });
      expect(shape.width).toBeGreaterThan(0);
    }
    expect(() => textShape('?', { height: 40, pen: 4, gap: 4, x: 0, y: 0 })).toThrow();
  });
});

const rms = (s: Sound): number => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);
const db = (x: number): number => 20 * Math.log10(x);

describe('audio', () => {
  test('is reproducible', () => {
    const a = allSounds();
    const b = allSounds();
    for (const [name, sound] of a) {
      expect(Buffer.from(encodeWav(sound)).equals(Buffer.from(encodeWav(b.get(name)!))), name).toBe(
        true,
      );
    }
  });

  test('every sample set shares the basic hit', () => {
    const normal = encodeWav(hitSound('normal', 'hitnormal'));
    expect(Buffer.from(encodeWav(hitSound('soft', 'hitnormal'))).equals(Buffer.from(normal))).toBe(
      true,
    );
    expect(Buffer.from(encodeWav(hitSound('drum', 'hitnormal'))).equals(Buffer.from(normal))).toBe(
      true,
    );
  });

  test('keeps the relative levels: additions below the hit, ticks far below', () => {
    const hit = rms(hitSound('normal', 'hitnormal'));
    const relative = (s: Sound): number => db(rms(s) / hit);
    expect(relative(hitSound('normal', 'hitwhistle'))).toBeLessThan(-4);
    expect(relative(hitSound('normal', 'hitfinish'))).toBeLessThan(-3);
    expect(relative(hitSound('normal', 'slidertick'))).toBeLessThan(-12);
    for (const s of allSounds().values()) {
      expect(s.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(1);
    }
  });

  test('the spinner loop joins without a step', () => {
    const spin = allSounds().get('spinnerspin.wav')!;
    expect(spin.length).toBe(SAMPLE_RATE / 2);
    const step = Math.abs(spin[0]! - spin[spin.length - 1]!);
    const typical = Math.abs(spin[1]! - spin[0]!);
    expect(step).toBeLessThanOrEqual(typical * 1.01);
  });
});
