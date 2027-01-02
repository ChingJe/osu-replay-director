import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SkinFile } from '../build.ts';
import { PACKAGE_DIR } from '../location.ts';
import { writeFiles } from '../write-files.ts';
import type { Written } from '../write-files.ts';
import { buildSamples } from './build.ts';

const STAMP_FILE = '.build-stamp';
const SOURCES = path.join(PACKAGE_DIR, 'src');

interface Stamp {
  inputs: string;
  files: string[];
}

function sourcesHash(): string {
  const hash = createHash('sha256');
  const names = readdirSync(SOURCES, { recursive: true, encoding: 'utf8' })
    .map((name) => name.split(path.sep).join('/'))
    .filter((name) => name.endsWith('.ts'))
    .sort();
  for (const name of names) {
    hash
      .update(`${name}\0`)
      .update(readFileSync(path.join(SOURCES, name)))
      .update('\0');
  }
  return hash.digest('hex');
}

function upToDate(dir: string, inputs: string): boolean {
  try {
    const stamp = JSON.parse(readFileSync(path.join(dir, STAMP_FILE), 'utf8')) as Stamp;
    if (stamp.inputs !== inputs || !Array.isArray(stamp.files)) return false;
    return stamp.files.every((name) => statSync(path.join(dir, name)).isFile());
  } catch {
    return false;
  }
}

export function writeSamples(dir: string): Written & { files: ReadonlyMap<string, SkinFile> } {
  const inputs = sourcesHash();
  const files = buildSamples();
  const counts = writeFiles(dir, files, [STAMP_FILE]);
  const stamp: Stamp = { inputs, files: [...files.keys()].sort() };
  writeFileSync(path.join(dir, STAMP_FILE), `${JSON.stringify(stamp)}\n`);
  return { files, ...counts };
}

export function ensureSamples(dir: string): boolean {
  if (upToDate(dir, sourcesHash())) return false;
  writeSamples(dir);
  return true;
}
