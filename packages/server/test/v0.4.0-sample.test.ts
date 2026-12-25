// The stores read the 0.4.0 samples they wrote and write the same bytes again.
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { describeSampleProject, useTempStore } from './format-sample-stores.ts';

const fixture = (name: string): string =>
  fileURLToPath(new URL(`../../core/test/fixtures/v0.4.0/${name}`, import.meta.url));

describeSampleProject(
  'the 0.4.0 sample horizontal project',
  fixture('project-horizontal.json'),
  'sample040hor',
);
describeSampleProject(
  'the 0.4.0 sample vertical project',
  fixture('project-vertical.json'),
  'sample040ver',
  'vertical',
);

describe('the 0.4.0 sample vertical layout preset in the layout preset store', () => {
  const at = useTempStore();
  const id = 'sample-040-vertical';

  it('is read as it is and written back with the same bytes', async () => {
    const folder = path.join(at.root, 'layouts');
    await mkdir(folder);
    const file = path.join(folder, `${id}.json`);
    await copyFile(fixture('layout-preset-vertical.json'), file);
    const store = new LayoutPresetStore(() => folder, at.warn);
    const read = await store.get(id);
    expect(read.layoutPreset).toMatchObject({ version: 2, shape: 'vertical' });
    expect(await readdir(folder)).toEqual([`${id}.json`]);
    await store.save(id, read.layoutPreset);
    expect(await readFile(file, 'utf-8')).toBe(
      await readFile(fixture('layout-preset-vertical.json'), 'utf-8'),
    );
    expect(at.warnings).toEqual([]);
  });
});
