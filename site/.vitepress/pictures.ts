/** The list of the site's pictures, written with their files and read while the site is built. */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface Picture {
  /** The size the picture was taken at, CSS pixels: it is never shown larger. */
  readonly width: number;
  readonly height: number;
  /** The widths of its files, `<name>-<width>.webp`, pixels, narrowest first. */
  readonly widths: readonly number[];
}

export const MANIFEST = 'pictures.json';

export function readPictures(folder: string): Record<string, Picture> {
  const file = path.join(folder, MANIFEST);
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, Picture>;
}
