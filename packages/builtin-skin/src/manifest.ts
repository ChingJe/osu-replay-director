/**
 * Content hashes of the generated files.
 *
 * Images are hashed by their decoded pixels (size + RGBA) rather than by
 * their PNG bytes: the compressed bytes depend on the zlib build, while the
 * pixels depend only on the generator. Other files are hashed as is.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SkinFile } from './build.ts';
import { decodePng } from './png.ts';

export const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKINS_DIR = path.join(PACKAGE_DIR, 'skins');
export const MANIFEST_PATH = path.join(PACKAGE_DIR, 'manifest.json');

/** `{ "<style>/<file>": "<sha256>" }`, sorted by key. */
export type Manifest = Record<string, string>;

export function imageHash(width: number, height: number, rgba: Uint8Array): string {
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  return createHash('sha256').update(header).update(rgba).digest('hex');
}

export function fileHash(file: SkinFile): string {
  return file.kind === 'image'
    ? imageHash(file.width, file.height, file.rgba)
    : createHash('sha256').update(file.bytes).digest('hex');
}

/** Hash of a file on disk, computed the same way as {@link fileHash}. */
export function diskHash(filePath: string): string {
  const bytes = new Uint8Array(readFileSync(filePath));
  if (filePath.toLowerCase().endsWith('.png')) {
    const png = decodePng(bytes);
    return imageHash(png.width, png.height, png.rgba);
  }
  return createHash('sha256').update(bytes).digest('hex');
}

export function readManifest(): Manifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
}

export function sortedManifest(entries: Iterable<[string, string]>): Manifest {
  return Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
