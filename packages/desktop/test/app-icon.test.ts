import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const assets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The width and height of PNG data, from its header chunk. */
function pngSize(data: Buffer): { width: number; height: number } {
  expect(data.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(data.toString('ascii', 12, 16)).toBe('IHDR');
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

describe('the app icon', () => {
  it('has a large drawing and a 16 px one placed on the pixel grid', () => {
    const large = readFileSync(path.join(assets, 'icon.svg'), 'utf8');
    const small = readFileSync(path.join(assets, 'icon-16.svg'), 'utf8');
    expect(large).toContain('viewBox="0 0 256 256"');
    expect(small).toContain('viewBox="0 0 16 16"');
    expect(small).toContain('shape-rendering="crispEdges"');
  });

  it('is the same drawing as the mark on the welcome screen', () => {
    const copy = path.join(assets, '..', '..', 'web', 'src', 'shell', 'app-mark.svg');
    expect(readFileSync(copy, 'utf8')).toBe(readFileSync(path.join(assets, 'icon.svg'), 'utf8'));
  });

  it('has a square PNG of every size', () => {
    for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
      const data = readFileSync(path.join(assets, 'png', `icon-${size}.png`));
      expect(pngSize(data), `${size}`).toEqual({ width: size, height: size });
    }
  });

  it('has an ICO holding 16 to 256 px', () => {
    const ico = readFileSync(path.join(assets, 'icon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const entry = 6 + 16 * i;
      const width = ico.readUInt8(entry) || 256;
      const length = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      expect(offset + length).toBeLessThanOrEqual(ico.length);
      // Each image is PNG data of the size its entry gives.
      expect(pngSize(ico.subarray(offset, offset + length))).toEqual({
        width,
        height: width,
      });
      sizes.push(width);
    }
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
  });

  it('has an ICNS of PNG entries', () => {
    const icns = readFileSync(path.join(assets, 'icon.icns'));
    expect(icns.toString('ascii', 0, 4)).toBe('icns');
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    const entries = new Map<string, number>();
    for (let offset = 8; offset < icns.length;) {
      const type = icns.toString('ascii', offset, offset + 4);
      const length = icns.readUInt32BE(offset + 4);
      entries.set(type, pngSize(icns.subarray(offset + 8, offset + length)).width);
      offset += length;
    }
    expect(Object.fromEntries(entries)).toEqual({
      icp4: 16,
      icp5: 32,
      icp6: 64,
      ic07: 128,
      ic08: 256,
      ic09: 512,
      ic11: 32,
      ic12: 64,
      ic13: 256,
      ic14: 512,
    });
  });
});
