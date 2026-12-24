/**
 * The format 2 samples (`packages/core/test/fixtures/format-2`) through the stores that wrote
 * them: each store reads its sample as it is (a project of format 2 is not upgraded, a layout
 * preset is not rewritten in another format and keeps no backup), and saving what it read writes
 * the same bytes (a layout preset's beatmap card, which the sample stores without `Show mods`, is
 * written with it off, and its leaderboard without the source nobody chose). The samples are never made again after the release that first writes format 2
 * (see the README next to them).
 */
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const fixture = (name: string): string =>
  fileURLToPath(new URL(`../../core/test/fixtures/format-2/${name}`, import.meta.url));

/** The ids the samples were made with (the names of their files). */
const PROJECT_ID = 'formatsample';
const LAYOUT_PRESET_ID = 'format-sample-layout';

let root: string;
let warnings: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  warnings = [];
});
afterEach(() => removeTempRoot(root));

const warn = (message: string): void => {
  warnings.push(message);
};

describe('the format 2 sample project in the project store', () => {
  async function stored(): Promise<{ store: ProjectStore; file: string }> {
    const folder = path.join(root, 'projects');
    await mkdir(folder);
    const file = path.join(folder, `${PROJECT_ID}.json`);
    await copyFile(fixture('project.json'), file);
    return { store: new ProjectStore(() => folder, warn), file };
  }

  it('is read as a project of format 2, which the page does not upgrade', async () => {
    const { store } = await stored();
    const read = await store.get(PROJECT_ID);
    expect(read).toMatchObject({ status: 'ok', version: 2 });
    expect(warnings).toEqual([]);
    const [summary] = await store.list();
    expect(summary).toMatchObject({ id: PROJECT_ID, damaged: false });
  });

  it('is written back with the same bytes, and no backup is kept beside it', async () => {
    const { store, file } = await stored();
    const read = await store.get(PROJECT_ID);
    if (read.status !== 'ok') throw new Error('not read');
    await store.save(PROJECT_ID, read.meta as ProjectMeta, read.project, false);
    expect(await readFile(file, 'utf-8')).toBe(await readFile(fixture('project.json'), 'utf-8'));
    expect(await readdir(path.dirname(file))).toEqual([`${PROJECT_ID}.json`]);
  });

  it('is written as a new project with the same bytes', async () => {
    const { store } = await stored();
    const read = await store.get(PROJECT_ID);
    if (read.status !== 'ok') throw new Error('not read');
    const other = new ProjectStore(() => path.join(root, 'copy'), warn);
    await other.save(PROJECT_ID, read.meta, read.project, true);
    expect(await readFile(path.join(root, 'copy', `${PROJECT_ID}.json`), 'utf-8')).toBe(
      await readFile(fixture('project.json'), 'utf-8'),
    );
  });
});

describe('the format 2 sample layout preset in the layout preset store', () => {
  async function stored(): Promise<{ store: LayoutPresetStore; folder: string }> {
    const folder = path.join(root, 'layouts');
    await mkdir(folder);
    await copyFile(fixture('layout-preset.json'), path.join(folder, `${LAYOUT_PRESET_ID}.json`));
    return { store: new LayoutPresetStore(() => folder, warn), folder };
  }

  it('is read as it is: no rewrite in another format, no backup, no warning', async () => {
    const { store, folder } = await stored();
    const read = await store.get(LAYOUT_PRESET_ID);
    expect(read.layoutPreset).toMatchObject({ version: 2, manifest: { name: 'Format sample' } });
    expect(warnings).toEqual([]);
    expect(await readdir(folder)).toEqual([`${LAYOUT_PRESET_ID}.json`]);
    expect(await readFile(path.join(folder, `${LAYOUT_PRESET_ID}.json`), 'utf-8')).toBe(
      await readFile(fixture('layout-preset.json'), 'utf-8'),
    );
  });

  it('is written back as it was, with the beatmap card it had before Show mods read as off', async () => {
    const { store, folder } = await stored();
    const read = await store.get(LAYOUT_PRESET_ID);
    await store.save(LAYOUT_PRESET_ID, read.layoutPreset);
    const written = JSON.parse(
      await readFile(path.join(folder, `${LAYOUT_PRESET_ID}.json`), 'utf-8'),
    ) as {
      parts: {
        scenes: { beatmapCard: { options: Record<string, unknown> }[] };
        tracks: { video: { clips?: { type?: string; options: Record<string, unknown> }[] }[] };
      };
    };
    // The sample was written before the option existed: its beatmap card is read without chips.
    for (const look of written.parts.scenes.beatmapCard) {
      expect(look.options.showMods).toBe(false);
      delete look.options.showMods;
    }
    // The source its leaderboard has, chosen or not, is read as nobody's choice.
    for (const { clips = [] } of written.parts.tracks.video) {
      for (const { type, options } of clips) {
        if (type !== 'leaderboard') continue;
        expect(options).not.toHaveProperty('scoresFrom');
        options.scoresFrom = 'website';
      }
    }
    expect(written).toEqual(JSON.parse(await readFile(fixture('layout-preset.json'), 'utf-8')));
  });
});
