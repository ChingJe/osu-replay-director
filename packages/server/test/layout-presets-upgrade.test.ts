/**
 * A layout preset that an earlier version saved and that uses a style pack: the main process
 * hands it to the page as the file holds it, and writes back the version the page upgraded (by the
 * packs installed), as no edit of the user's.
 */
import { readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, upgradeLayoutPreset } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { LayoutPresetService } from '../src/layout-presets/service.ts';
import { makeTempRoot, removeTempRoot, testStylePacks } from './helpers.ts';

const fixture = (name: string, folder = 'v1-hand-made'): string =>
  readFileSync(
    fileURLToPath(new URL(`../../core/test/fixtures/${folder}/${name}`, import.meta.url)),
    'utf-8',
  );

let root: string;
let folder: string;
let changes: number;
const OLD_TIME = new Date('2026-01-02T03:04:05.000Z');

function service(): LayoutPresetService {
  return new LayoutPresetService({
    stylePacks: testStylePacks(root),
    libraryDir: () => path.join(root, 'library'),
    skins: async () => [],
    ffmpegReady: async () => false,
    onChange: () => changes++,
    warn: () => {},
  });
}

/** Puts the preset file `name` in the library, saved long ago. */
async function keep(id: string, text: string): Promise<string> {
  const file = path.join(folder, `${id}.json`);
  await writeFile(file, text);
  await utimes(file, OLD_TIME, OLD_TIME);
  return file;
}

/** The preset of the file as the page upgrades it. */
const upgraded = (text: string): LayoutPreset =>
  upgradeLayoutPreset(JSON.parse(text), BUILTIN_STYLES) as LayoutPreset;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'layout-presets');
  await mkdir(folder, { recursive: true });
  changes = 0;
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('layout presets of the earlier format that use a style pack', () => {
  it('are handed to the page as the files hold them, and not written by reading', async () => {
    const text = fixture('layout-preset-style-pack.json');
    const file = await keep('pack', text);
    // One that uses no pack is written in the new format as soon as it is read, as before.
    await keep('plain', fixture('layout-preset.json', 'v0.2.2'));
    const layoutPresets = service();
    const listed = await layoutPresets.list();
    expect(listed.map((entry) => entry.id).sort()).toEqual(['pack', 'plain']);
    expect(await readFile(file, 'utf-8')).toBe(text);
    expect(await layoutPresets.pendingUpgrades()).toEqual([
      { id: 'pack', layoutPreset: JSON.parse(text) },
    ]);
    expect(await readdir(folder)).not.toContain('pack.json.v1-backup');
  });

  it('are written in the new format with the old file kept, and no edit of the user', async () => {
    const text = fixture('layout-preset-style-pack.json');
    const file = await keep('pack', text);
    const layoutPresets = service();
    const before = (await layoutPresets.get('pack')).modifiedAt;
    expect(await layoutPresets.writeUpgraded('pack', upgraded(text))).toBe(true);
    expect(changes).toBe(1);
    expect(JSON.parse(await readFile(file, 'utf-8'))).toMatchObject({ version: 2 });
    expect(await readFile(`${file}.v1-backup`, 'utf-8')).toBe(text);
    // The time it was saved, which the list shows and orders by, is the old one.
    expect((await stat(file)).mtime).toEqual(OLD_TIME);
    const after = await layoutPresets.get('pack');
    expect(after.modifiedAt).toBe(before);
    expect(after.layoutPreset).toEqual(upgraded(text));
    // Once: the next read finds the new format, and there is nothing more to upgrade.
    expect(await layoutPresets.pendingUpgrades()).toEqual([]);
    expect(await layoutPresets.writeUpgraded('pack', upgraded(text))).toBe(false);
    expect(await readFile(`${file}.v1-backup`, 'utf-8')).toBe(text);
    expect(changes).toBe(1);
  });

  it('are not written as something other than the file holds', async () => {
    const text = fixture('layout-preset-style-pack.json');
    const file = await keep('pack', text);
    const other = upgraded(text);
    other.manifest = { ...other.manifest, name: 'Another' };
    await expect(service().writeUpgraded('pack', other)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(service().writeUpgraded('pack', sampleLayoutPreset())).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(await readFile(file, 'utf-8')).toBe(text);
    expect(await readdir(folder)).toEqual(['pack.json']);
  });

  it('are left alone when the file is gone or is not of the earlier format', async () => {
    const layoutPresets = service();
    expect(await layoutPresets.writeUpgraded('missing', sampleLayoutPreset())).toBe(false);
    await keep('now', JSON.stringify(sampleLayoutPreset()));
    expect(await layoutPresets.writeUpgraded('now', sampleLayoutPreset())).toBe(false);
    expect(await readdir(folder)).toEqual(['now.json']);
  });
});

describe('a write of the upgraded preset that other changes race', () => {
  it('loses to a save of the same preset asked for meanwhile', async () => {
    const text = fixture('layout-preset-style-pack.json');
    const file = await keep('pack', text);
    const layoutPresets = service();
    const saved = sampleLayoutPreset('Saved by the user');
    const [written] = await Promise.all([
      layoutPresets.writeUpgraded('pack', upgraded(text)),
      layoutPresets.save('pack', saved),
    ]);
    expect(written).toBe(true);
    // The save came last: it is what is there, with its own time, not the old one.
    const now = JSON.parse(await readFile(file, 'utf-8'));
    expect(now.manifest.name).toBe('Saved by the user');
    expect((await stat(file)).mtime.getTime()).toBeGreaterThan(OLD_TIME.getTime());
  });

  it('does not bring back a preset deleted meanwhile', async () => {
    const text = fixture('layout-preset-style-pack.json');
    await keep('pack', text);
    const layoutPresets = service();
    const [, written] = await Promise.all([
      layoutPresets.delete('pack', async (target) => {
        await rm(target);
      }),
      layoutPresets.writeUpgraded('pack', upgraded(text)),
    ]);
    expect(written).toBe(false);
    expect(await readdir(folder)).toEqual([]);
  });

  it('is not written over a save asked for first', async () => {
    const text = fixture('layout-preset-style-pack.json');
    await keep('again', text);
    const layoutPresets = service();
    await layoutPresets.save('again', sampleLayoutPreset('Newer'));
    const second = await layoutPresets.writeUpgraded('again', upgraded(text));
    expect(second).toBe(false);
    expect(JSON.parse(await readFile(path.join(folder, 'again.json'), 'utf-8')).manifest.name).toBe(
      'Newer',
    );
  });
});

describe('deleting a layout preset that was rewritten in the new format', () => {
  const trashed = async (target: string): Promise<void> => {
    await rm(target);
  };

  it('removes the copy kept of the file of the format before', async () => {
    const text = fixture('layout-preset-style-pack.json');
    await keep('pack', text);
    const layoutPresets = service();
    expect(await layoutPresets.writeUpgraded('pack', upgraded(text))).toBe(true);
    expect(await readdir(folder)).toContain('pack.json.v1-backup');
    await layoutPresets.delete('pack', trashed);
    expect(await readdir(folder)).toEqual([]);
  });

  it('is no error when there is no copy', async () => {
    await keep('plain', JSON.stringify(sampleLayoutPreset('Plain')));
    await service().delete('plain', trashed);
    expect(await readdir(folder)).toEqual([]);
  });
});
