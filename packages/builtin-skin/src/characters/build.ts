/** Writes the pictures of the built-in styles that have some, when what draws them has changed. */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodePng } from '../png.ts';
import { hornsPictures } from './horns/pictures.ts';

/** The width of every picture, in pixels. */
const WIDTH = 1600;
const STYLES = { 'character.horns': hornsPictures } as const;

/** The code the pictures come from. */
export const SOURCES = [import.meta.dirname, path.join(import.meta.dirname, '..', 'png.ts')];

function filesIn(place: string): string[] {
  if (path.extname(place) !== '') return [place];
  const names = readdirSync(place, { recursive: true, withFileTypes: true });
  return names
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/** What the pictures depend on, as one hash. */
function hashOf(sources: readonly string[], width: number): string {
  const hash = createHash('sha256').update(String(width));
  for (const file of sources.flatMap(filesIn)) {
    hash.update(`\0${path.basename(file)}\0`).update(readFileSync(file));
  }
  return hash.digest('hex');
}

interface Stamp {
  readonly sources: string;
  readonly files: readonly string[];
}

function readStamp(file: string): Stamp | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Stamp;
  } catch {
    return null;
  }
}

export interface BuildOptions {
  /** One sub-folder per style is written in it. */
  readonly folder: string;
  readonly width?: number;
  readonly sources?: readonly string[];
}

/** How many pictures it wrote; 0 when those in `folder` are of the same sources. */
export function buildStylePictures(options: BuildOptions): number {
  const { folder, width = WIDTH, sources = SOURCES } = options;
  // Beside the folder, not in it: the packaged application gets the folder as it is.
  const stampFile = `${folder}.json`;
  const wanted = hashOf(sources, width);
  const stamp = readStamp(stampFile);
  const whole = stamp?.files.every((file) => existsSync(path.join(folder, file)));
  if (stamp?.sources === wanted && whole === true) return 0;
  // Gone first, so that a build that is cut short is not taken for a whole one.
  rmSync(stampFile, { force: true });
  rmSync(folder, { recursive: true, force: true });
  const files: string[] = [];
  for (const [style, draw] of Object.entries(STYLES)) {
    mkdirSync(path.join(folder, style, 'images'), { recursive: true });
    const { size, pictures } = draw(width);
    for (const [name, pixels] of pictures) {
      const file = path.posix.join(style, 'images', `${name}.png`);
      writeFileSync(path.join(folder, file), encodePng(size.width, size.height, pixels));
      files.push(file);
    }
  }
  const made: Stamp = { sources: wanted, files };
  writeFileSync(stampFile, `${JSON.stringify(made, null, 2)}\n`);
  return files.length;
}
