import { mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAside } from '../src/fs/aside.ts';
import {
  KEPT_ASIDE_COPIES,
  SETTINGS_TEMPORARY_MIN_AGE_MS,
  tidySettingsFolder,
} from '../src/settings/folder-tidy.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** Names `rm` refuses to remove, as a locked file would be. */
const locked = vi.hoisted(() => ({ names: new Set<string>() }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  const rm = (async (...args: Parameters<typeof original.rm>) => {
    if (locked.names.has(String(args[0]).split(/[\\/]/).pop() ?? '')) {
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    }
    return original.rm(...args);
  }) as typeof original.rm;
  return { ...original, rm };
});

const FILES = ['machine-settings.json', 'export-queue.json'] as const;
const NOW = Date.UTC(2026, 11, 1, 12);
const UUID = '0123abcd-0123-4abc-8def-0123456789ab';

let folder: string;
let warnings: string[];

beforeEach(async () => {
  folder = await makeTempRoot();
  warnings = [];
  locked.names.clear();
});

afterEach(async () => {
  await removeTempRoot(folder);
});

/** Writes `name` with the modification time `ageMs` before `NOW`. */
async function put(name: string, ageMs: number): Promise<void> {
  const file = path.join(folder, name);
  await writeFile(file, name);
  const time = new Date(NOW - ageMs);
  await utimes(file, time, time);
}

const DAY = 24 * 60 * 60 * 1000;

async function tidy(): Promise<void> {
  await tidySettingsFolder({
    folder,
    files: FILES,
    keepEveryCopyOf: ['export-queue.json'],
    now: NOW,
    warn: (message) => warnings.push(message),
  });
}

const names = async (): Promise<string[]> => (await readdir(folder)).sort();

describe('temporary files of the settings folder', () => {
  it('removes the leftovers of the files the application writes and nothing else', async () => {
    await put(`export-queue.json.${UUID}.tmp`, DAY);
    await put(`machine-settings.json.${UUID}.tmp`, DAY);
    await put('export-queue.json', DAY);
    await put(`notes.txt.${UUID}.tmp`, DAY);
    await put('something.tmp', DAY);
    await put(`export-queue.json.${UUID}.tmp.bak`, DAY);
    await put(`other.json.${UUID}.tmp`, DAY);
    await mkdir(path.join(folder, `export-queue.json.${UUID.replace('0123', '4567')}.tmp`));

    await tidy();

    expect(await names()).toEqual(
      [
        `export-queue.json.${UUID.replace('0123', '4567')}.tmp`,
        `export-queue.json.${UUID}.tmp.bak`,
        'export-queue.json',
        `notes.txt.${UUID}.tmp`,
        `other.json.${UUID}.tmp`,
        'something.tmp',
      ].sort(),
    );
    expect(warnings).toEqual([]);
  });

  it('leaves a temporary file young enough to belong to a write under way', async () => {
    await put(`export-queue.json.${UUID}.tmp`, SETTINGS_TEMPORARY_MIN_AGE_MS - 60_000);
    await tidy();
    expect(await names()).toEqual([`export-queue.json.${UUID}.tmp`]);
  });

  it('removes the others and reports a leftover that cannot be removed', async () => {
    const stuck = `export-queue.json.${UUID}.tmp`;
    await put(stuck, DAY);
    await put(`machine-settings.json.${UUID}.tmp`, DAY);
    locked.names.add(stuck);

    await tidy();

    expect(await names()).toEqual([stuck]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(stuck);
  });

  it('does nothing, quietly, when the folder is missing', async () => {
    await removeTempRoot(folder);
    await tidy();
    expect(warnings).toEqual([]);
    await mkdir(folder);
  });
});

describe('copies of an unreadable file that were set aside', () => {
  it(`keeps the newest ${KEPT_ASIDE_COPIES} of each file and removes the older ones`, async () => {
    const file = 'machine-settings.json';
    // Six copies, the age growing with the number except that .damaged-3 is the newest.
    await put(`${file}.damaged`, 6 * DAY);
    await put(`${file}.damaged-2`, 5 * DAY);
    await put(`${file}.damaged-3`, 1 * DAY);
    await put(`${file}.damaged-4`, 4 * DAY);
    await put(`${file}.damaged-5`, 2 * DAY);
    await put(`${file}.damaged-6`, 3 * DAY);
    await put(file, 0);
    await put('export-queue.json.damaged', 9 * DAY);
    await put('notes.json.damaged', 9 * DAY);
    await put(`${file}.damaged-x`, 9 * DAY);
    await put(`${file}.damaged-1`, 9 * DAY);

    await tidy();

    expect(await names()).toEqual(
      [
        file,
        `${file}.damaged-1`,
        `${file}.damaged-3`,
        `${file}.damaged-5`,
        `${file}.damaged-6`,
        `${file}.damaged-x`,
        'export-queue.json.damaged',
        'notes.json.damaged',
      ].sort(),
    );
    expect(warnings).toEqual([]);
  });

  it('prunes the copies that setAside makes', async () => {
    const file = path.join(folder, 'machine-settings.json');
    for (let n = 0; n < 5; n++) {
      await writeFile(file, `v${n}`);
      const aside = await setAside(file);
      const time = new Date(NOW - (5 - n) * DAY);
      await utimes(aside, time, time);
    }
    await tidy();
    expect(await names()).toEqual([
      'machine-settings.json.damaged-3',
      'machine-settings.json.damaged-4',
      'machine-settings.json.damaged-5',
    ]);
  });

  it('keeps every copy of a file whose copies are the only record of something', async () => {
    const copiesOf = (file: string) =>
      [1, 2, 3, 4, 5].map((n) => `${file}.damaged${n === 1 ? '' : `-${n}`}`);
    const queue = copiesOf('export-queue.json');
    const settings = copiesOf('machine-settings.json');
    for (const copies of [queue, settings]) {
      for (const [index, name] of copies.entries()) await put(name, (9 - index) * DAY);
    }
    await put(`export-queue.json.${UUID}.tmp`, DAY);
    await tidy();
    expect(await names()).toEqual([...queue, ...settings.slice(2)].sort());
  });

  it('keeps everything while there are no more than the limit', async () => {
    await put('machine-settings.json.damaged', 5 * DAY);
    await put('machine-settings.json.damaged-2', 4 * DAY);
    await tidy();
    expect(await names()).toEqual([
      'machine-settings.json.damaged',
      'machine-settings.json.damaged-2',
    ]);
  });

  it('reports a copy that cannot be removed and still removes the others', async () => {
    const file = 'machine-settings.json';
    await put(`${file}.damaged`, 9 * DAY);
    await put(`${file}.damaged-2`, 8 * DAY);
    await put(`${file}.damaged-3`, 3 * DAY);
    await put(`${file}.damaged-4`, 2 * DAY);
    await put(`${file}.damaged-5`, 1 * DAY);
    locked.names.add(`${file}.damaged`);

    await tidy();

    expect(await names()).toEqual([
      `${file}.damaged`,
      `${file}.damaged-3`,
      `${file}.damaged-4`,
      `${file}.damaged-5`,
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(`${file}.damaged`);
  });
});
