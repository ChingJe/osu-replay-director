import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileBytes } from './build.ts';
import type { SkinFile } from './build.ts';
import { diskHash, fileHash } from './manifest.ts';

export interface Written {
  written: number;
  removed: number;
}

function filesBelow(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    );
}

export function writeFiles(
  dir: string,
  files: ReadonlyMap<string, SkinFile>,
  keep: readonly string[] = [],
): Written {
  mkdirSync(dir, { recursive: true });
  let written = 0;
  for (const [name, file] of files) {
    const target = path.join(dir, name);
    if (existsSync(target)) {
      const same =
        file.kind === 'image'
          ? diskHash(target) === fileHash(file)
          : Buffer.from(readFileSync(target)).equals(file.bytes);
      if (same) continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, fileBytes(file));
    written++;
  }
  let removed = 0;
  for (const name of filesBelow(dir)) {
    if (!files.has(name) && !keep.includes(name)) {
      rmSync(path.join(dir, name));
      removed++;
    }
  }
  return { written, removed };
}
