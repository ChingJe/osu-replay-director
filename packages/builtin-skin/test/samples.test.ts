import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { newSampleFolder } from '../../../test-support/practice-samples.ts';
import { diskHash, readManifest } from '../src/manifest.ts';
import { ensureSamples } from '../src/samples/output.ts';

const MAX_BYTES = 5 * 1024 * 1024;
const folders: string[] = [];

function generated(): string {
  const dir = newSampleFolder();
  folders.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

function pinned(): Map<string, string> {
  return new Map(
    Object.entries(readManifest())
      .filter(([key]) => key.startsWith('samples/'))
      .map(([key, hash]) => [key.slice('samples/'.length), hash]),
  );
}

function stamped(dir: string): string[] {
  const stamp = JSON.parse(readFileSync(path.join(dir, '.build-stamp'), 'utf8')) as {
    files: string[];
  };
  return stamp.files;
}

test('generating the practice data twice gives the same bytes and the pinned digests', () => {
  const first = generated();
  const second = generated();
  const digests = pinned();
  const names = stamped(first);
  expect(names).toEqual([...digests.keys()].sort());
  expect(stamped(second)).toEqual(names);
  let total = 0;
  for (const name of names) {
    const bytes = readFileSync(path.join(first, name));
    expect(readFileSync(path.join(second, name)).equals(bytes), `${name} bytes`).toBe(true);
    expect(diskHash(path.join(first, name)), name).toBe(digests.get(name));
    total += bytes.length;
  }
  expect(total).toBeLessThanOrEqual(MAX_BYTES);
});

test('the practice data is generated again only when it is not all there', () => {
  const dir = folders[0] ?? generated();
  const name = stamped(dir)[0]!;
  const written = statSync(path.join(dir, name)).mtimeMs;
  expect(ensureSamples(dir)).toBe(false);
  expect(statSync(path.join(dir, name)).mtimeMs).toBe(written);
  rmSync(path.join(dir, name));
  expect(ensureSamples(dir)).toBe(true);
  expect(diskHash(path.join(dir, name))).toBe(pinned().get(name));
});

test('the practice data is generated again when its sources change', () => {
  const dir = folders[1] ?? generated();
  const stampFile = path.join(dir, '.build-stamp');
  const stamp: unknown = JSON.parse(readFileSync(stampFile, 'utf8'));
  writeFileSync(stampFile, JSON.stringify({ ...(stamp as object), inputs: 'other sources' }));
  expect(ensureSamples(dir)).toBe(true);
  expect(JSON.parse(readFileSync(stampFile, 'utf8'))).toEqual(stamp);
});
