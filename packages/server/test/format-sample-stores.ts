// What the tests of the stored samples in the stores of the main process share.
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** A temp folder and the warnings of each test of the file that calls it. */
export function useTempStore() {
  const at = {
    root: '',
    warnings: [] as string[],
    warn: (message: string): void => {
      at.warnings.push(message);
    },
  };
  beforeEach(async () => {
    at.root = await makeTempRoot();
    at.warnings = [];
  });
  afterEach(() => removeTempRoot(at.root));
  return at;
}

/** The project store reads the sample at `fixture` as it is and writes the same bytes. */
export function describeSampleProject(
  name: string,
  fixture: string,
  id: string,
  shape?: 'vertical',
): void {
  describe(`${name} in the project store`, () => {
    const at = useTempStore();

    async function stored(): Promise<{ store: ProjectStore; file: string }> {
      const folder = path.join(at.root, 'projects');
      await mkdir(folder);
      const file = path.join(folder, `${id}.json`);
      await copyFile(fixture, file);
      return { store: new ProjectStore(() => folder, at.warn), file };
    }

    it('is read as a project of format 2, which the page does not upgrade', async () => {
      const { store } = await stored();
      const read = await store.get(id);
      expect(read).toMatchObject({ status: 'ok', version: 2 });
      expect(at.warnings).toEqual([]);
      const [summary] = await store.list();
      expect(summary).toMatchObject({ id, damaged: false });
      // Listing takes the shape from the header alone.
      expect(summary!.shape).toBe(shape);
    });

    it('is written back with the same bytes, and no backup is kept beside it', async () => {
      const { store, file } = await stored();
      const read = await store.get(id);
      if (read.status !== 'ok') throw new Error('not read');
      await store.save(id, read.meta as ProjectMeta, read.project, false);
      expect(await readFile(file, 'utf-8')).toBe(await readFile(fixture, 'utf-8'));
      expect(await readdir(path.dirname(file))).toEqual([`${id}.json`]);
    });

    it('is written as a new project with the same bytes', async () => {
      const { store } = await stored();
      const read = await store.get(id);
      if (read.status !== 'ok') throw new Error('not read');
      const other = new ProjectStore(() => path.join(at.root, 'copy'), at.warn);
      await other.save(id, read.meta, read.project, true);
      expect(await readFile(path.join(at.root, 'copy', `${id}.json`), 'utf-8')).toBe(
        await readFile(fixture, 'utf-8'),
      );
    });
  });
}
