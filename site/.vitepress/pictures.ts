/** What the pictures folder holds, read while the site is built. */

import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import path from 'node:path';

export interface Picture {
  readonly width: number;
  readonly height: number;
  /** `<name>.webp` is there, at the same size. */
  readonly webp: boolean;
  /** `<name>-800.webp` is there, 800 pixels wide. */
  readonly small: boolean;
}

/** The size in the header of a PNG file: the IHDR chunk always comes first. */
function pngSize(file: string): { width: number; height: number } {
  const header = Buffer.alloc(24);
  const handle = openSync(file, 'r');
  try {
    readSync(handle, header, 0, header.length, 0);
  } finally {
    closeSync(handle);
  }
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/** Every `<name>.png` of `folder` with its size and its WebP copies. */
export function readPictures(folder: string): Record<string, Picture> {
  if (!existsSync(folder)) return {};
  const files = new Set(readdirSync(folder));
  const pictures: Record<string, Picture> = {};
  for (const file of files) {
    if (!file.endsWith('.png')) continue;
    const name = file.slice(0, -'.png'.length);
    pictures[name] = {
      ...pngSize(path.join(folder, file)),
      webp: files.has(`${name}.webp`),
      small: files.has(`${name}-800.webp`),
    };
  }
  return pictures;
}
