/** The pictures of the manual site: the files made from the originals, and what a page offers. */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readPictures } from '../../site/.vitepress/pictures.ts';
import { rowSlot, sizesFor, widthsFor } from '../../site/.vitepress/slots.ts';
import { describeWithFfmpeg, FFMPEG } from '../../test-support/ffmpeg.ts';

const { buildPictures } = (await import(new URL('../site-images.mjs', import.meta.url).href)) as {
  buildPictures: (of: {
    originals: string;
    out: string;
    shots: { name: string; slot: string }[];
    readme: string[];
    copies: Record<string, string>;
  }) => number;
};
const { pngSize } = (await import(new URL('../site-png.mjs', import.meta.url).href)) as {
  pngSize: (file: string) => { width: number; height: number };
};

/** A picture of this size in one colour. */
function flat(file: string, width: number, height: number): void {
  const source = `color=c=0x202030:s=${width}x${height}`;
  const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-frames:v', '1', file];
  expect(spawnSync(FFMPEG, args, { windowsHide: true }).status).toBe(0);
}

describe('the widths a picture is offered at', () => {
  it('are one, one and a half and two pixels of what is shown, and two on a phone', () => {
    expect(widthsFor(1600, 3200, 'doc')).toEqual([716, 808, 1212, 1616, 3200]);
    expect(widthsFor(300, 600, 'side')).toEqual([300, 450, 600]);
  });

  it('follow how many pictures stand side by side', () => {
    expect([1, 2, 3, 4, 5].map(rowSlot)).toEqual(['doc', 'row-2', 'row-3', 'row-4', 'row-4']);
    expect(sizesFor(1600, 'row-4')).toBe('(max-width: 767px) min(193px, 50vw - 30px), 193px');
  });
});

describeWithFfmpeg('the files the site serves', () => {
  let folder = '';
  let out = '';

  beforeAll(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'site-pictures-'));
    const originals = path.join(folder, 'originals');
    out = path.join(folder, 'served');
    mkdirSync(path.join(originals, 'frames'), { recursive: true });
    mkdirSync(out);
    flat(path.join(originals, 'window.png'), 1000, 500);
    flat(path.join(originals, 'frames', 'cut.png'), 250, 84);
    writeFileSync(path.join(out, 'gone-100.webp'), '');
    writeFileSync(path.join(out, 'hero.webp'), '');
    buildPictures({
      originals,
      out,
      shots: [
        { name: 'window', slot: 'doc' },
        { name: 'cut', slot: 'side' },
        { name: 'absent', slot: 'doc' },
      ],
      readme: ['old-name'],
      copies: { 'old-name': 'window' },
    });
  });

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('are listed with the size the picture was taken at and the widths made', () => {
    // Taken at two pixels for each CSS pixel, but for the cuts of a frame.
    expect(readPictures(out)).toEqual({
      window: { width: 500, height: 250, widths: [500, 716, 750, 1000] },
      cut: { width: 250, height: 84, widths: [250] },
    });
    for (const width of [500, 716, 750, 1000]) {
      expect(existsSync(path.join(out, `window-${width}.webp`))).toBe(true);
    }
    expect(readPictures(path.join(folder, 'missing'))).toEqual({});
  });

  it('include a PNG of the size the picture was taken at for the README', () => {
    expect(pngSize(path.join(out, 'old-name.png'))).toEqual({ width: 500, height: 250 });
    expect(existsSync(path.join(out, 'window.png'))).toBe(false);
  });

  it('replace what was served before, but for the video and its still picture', () => {
    expect(existsSync(path.join(out, 'gone-100.webp'))).toBe(false);
    expect(existsSync(path.join(out, 'hero.webp'))).toBe(true);
  });
});
