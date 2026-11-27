import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOutputFolders } from '../src/files/output-folders.ts';

let root: string;
let file: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-output-folders-'));
  file = path.join(root, 'settings', 'output-folders.json');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the chosen output folders', () => {
  it('knows the folders added, exactly, and keeps them in the file', async () => {
    const folders = createOutputFolders(file);
    expect(await folders.has('//host/a')).toBe(false);
    await folders.add('//host/a');
    await folders.add('//host/b');
    expect(await folders.has('//host/a')).toBe(true);
    expect(await folders.has('//host/A')).toBe(false);
    expect(await folders.has('//host/a/')).toBe(false);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ folders: ['//host/b', '//host/a'] });
    expect(await createOutputFolders(file).has('//host/b')).toBe(true);
  });

  it('keeps the 20 chosen last, the same folder once', async () => {
    const folders = createOutputFolders(file);
    await Promise.all(Array.from({ length: 25 }, (_, i) => folders.add(`//host/${i}`)));
    await folders.add('//host/24');
    const saved = JSON.parse(await readFile(file, 'utf8')) as { folders: string[] };
    expect(saved.folders).toHaveLength(20);
    expect(saved.folders[0]).toBe('//host/24');
    expect(await folders.has('//host/4')).toBe(false);
    expect(await folders.has('//host/5')).toBe(true);
  });

  it('reads a missing or damaged file as no folders', async () => {
    expect(await createOutputFolders(file).has('//host/a')).toBe(false);
    await writeFile(path.join(root, 'bad.json'), '{"folders": [1, "//host/a"]');
    expect(await createOutputFolders(path.join(root, 'bad.json')).has('//host/a')).toBe(false);
    await writeFile(path.join(root, 'odd.json'), '{"folders": [1, "//host/a"]}');
    expect(await createOutputFolders(path.join(root, 'odd.json')).has('//host/a')).toBe(true);
  });
});
