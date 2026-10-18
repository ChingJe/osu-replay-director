/**
 * Shared check: regenerating a style gives exactly the committed files.
 * Each style has its own test file so that Vitest runs them in parallel.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { buildStyle } from '../src/build.ts';
import { SKINS_DIR } from '../src/location.ts';
import { diskHash, fileHash, readManifest } from '../src/manifest.ts';
import type { StyleName } from '../src/styles.ts';

export function expectRegeneratedStyle(style: StyleName): void {
  const manifest = readManifest();
  const expected = Object.keys(manifest)
    .filter((key) => key.startsWith(`${style}/`))
    .map((key) => key.slice(style.length + 1))
    .sort();
  const files = buildStyle(style);
  expect([...files.keys()].sort()).toEqual(expected);

  const dir = path.join(SKINS_DIR, style);
  expect(readdirSync(dir).sort()).toEqual(expected);
  for (const [name, file] of files) {
    const key = `${style}/${name}`;
    const target = path.join(dir, name);
    expect(existsSync(target), key).toBe(true);
    // The generator output matches the manifest...
    expect(fileHash(file), `${key} (generated)`).toBe(manifest[key]);
    // ...and so do the committed files.
    expect(diskHash(target), `${key} (committed)`).toBe(manifest[key]);
    if (file.kind !== 'image') {
      expect(Buffer.from(readFileSync(target)).equals(file.bytes), `${key} bytes`).toBe(true);
    }
  }
}
