/** The pictures of the manual site: what the build reads of them and the copies made of them. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPictures } from '../../site/.vitepress/pictures.ts';

const { webpCopies } = (await import(new URL('../site-images.mjs', import.meta.url).href)) as {
  webpCopies: (name: string, width: number) => { file: string; filter: string | null }[];
};

/** The first bytes of a PNG of this size, which is all that is read. */
function pngHeader(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

describe('the pictures of the site', () => {
  it('are listed with their size and the WebP copies that are there', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'site-pictures-'));
    try {
      writeFileSync(path.join(folder, 'wide.png'), pngHeader(1600, 969));
      writeFileSync(path.join(folder, 'wide.webp'), '');
      writeFileSync(path.join(folder, 'wide-800.webp'), '');
      writeFileSync(path.join(folder, 'bare.png'), pngHeader(248, 290));
      writeFileSync(path.join(folder, 'only.webp'), '');
      expect(readPictures(folder)).toEqual({
        wide: { width: 1600, height: 969, webp: true, small: true },
        bare: { width: 248, height: 290, webp: false, small: false },
      });
      expect(readPictures(path.join(folder, 'missing'))).toEqual({});
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('get a second, narrow copy only when they are wider than it', () => {
    expect(webpCopies('a', 800).map((copy) => copy.file)).toEqual(['a.webp']);
    expect(webpCopies('a', 801).map((copy) => copy.file)).toEqual(['a.webp', 'a-800.webp']);
  });
});
