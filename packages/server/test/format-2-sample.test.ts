/**
 * The format 2 samples (`packages/core/test/fixtures/format-2`) through the stores that wrote
 * them: each store reads its sample as it is (a project of format 2 is not upgraded, a layout
 * preset is not rewritten in another format and keeps no backup), and saving what it read writes
 * the same bytes (a layout preset's beatmap card, which the sample stores without `Show mods`, is
 * written with it off, its leaderboard without the source nobody chose, and its failure effect
 * without the style it no longer has). The samples are never
 * made again after the release that first writes format 2 (see the README next to them).
 */
import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { withoutStoredFailStyle } from '../../../test-support/stored-failure.ts';
import { withoutAddedCountry } from '../../../test-support/stored-country.ts';
import { withoutAddedExit } from '../../../test-support/stored-exit.ts';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { describeSampleProject, useTempStore } from './format-sample-stores.ts';

const fixture = (name: string): string =>
  fileURLToPath(new URL(`../../core/test/fixtures/format-2/${name}`, import.meta.url));

/** The ids the samples were made with (the names of their files). */
const PROJECT_ID = 'formatsample';
const LAYOUT_PRESET_ID = 'format-sample-layout';

const at = useTempStore();

describeSampleProject('the format 2 sample project', fixture('project.json'), PROJECT_ID);

describe('the format 2 sample layout preset in the layout preset store', () => {
  async function stored(): Promise<{ store: LayoutPresetStore; folder: string }> {
    const folder = path.join(at.root, 'layouts');
    await mkdir(folder);
    await copyFile(fixture('layout-preset.json'), path.join(folder, `${LAYOUT_PRESET_ID}.json`));
    return { store: new LayoutPresetStore(() => folder, at.warn), folder };
  }

  it('is read as it is: no rewrite in another format, no backup, no warning', async () => {
    const { store, folder } = await stored();
    const read = await store.get(LAYOUT_PRESET_ID);
    expect(read.layoutPreset).toMatchObject({ version: 2, manifest: { name: 'Format sample' } });
    expect(at.warnings).toEqual([]);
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
    const file = await readFile(fixture('layout-preset.json'), 'utf-8');
    expect(withoutAddedExit(withoutAddedCountry(written))).toEqual(
      withoutStoredFailStyle(JSON.parse(file) as unknown),
    );
  });
});
