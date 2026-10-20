import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  defaultLocalSourceSettings,
  localSourceSettingsFromJson,
  readLocalSourceSettings,
  writeLocalSourceSettings,
} from '../src/installs/settings.ts';
import type { LocalSourceSettings } from '../src/installs/settings.ts';
import { listTree, makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let file: string;

beforeEach(async () => {
  root = await makeTempRoot();
  file = path.join(root, 'local-sources.json');
});

afterEach(async () => {
  await removeTempRoot(root);
});

const absolute = (name: string) => path.resolve(path.sep, name);

describe('local source settings', () => {
  it('round-trips through the file, without leaving temporary files', async () => {
    const settings: LocalSourceSettings = {
      stable: { mode: 'manual', path: absolute('osu'), songsPath: absolute('songs') },
      lazer: { mode: 'off' },
    };
    await writeLocalSourceSettings(file, settings);
    expect(await readLocalSourceSettings(file)).toEqual(settings);
    expect(await listTree(root)).toEqual(['local-sources.json']);
    expect(JSON.parse(await readFile(file, 'utf-8')).version).toBe(1);
  });

  it('reads a missing, broken or foreign file as automatic detection', async () => {
    expect(await readLocalSourceSettings(file)).toEqual(defaultLocalSourceSettings());
    await writeFile(file, '{ not json');
    expect(await readLocalSourceSettings(file)).toEqual(defaultLocalSourceSettings());
    await writeFile(
      file,
      JSON.stringify({ version: 2, stable: { mode: 'off' }, lazer: { mode: 'off' } }),
    );
    expect(await readLocalSourceSettings(file)).toEqual(defaultLocalSourceSettings());
  });

  it('rejects manual modes without an absolute path and unknown modes', () => {
    const base = { version: 1, lazer: { mode: 'auto' } };
    expect(localSourceSettingsFromJson({ ...base, stable: { mode: 'manual' } })).toBeNull();
    expect(
      localSourceSettingsFromJson({ ...base, stable: { mode: 'manual', path: 'relative' } }),
    ).toBeNull();
    expect(
      localSourceSettingsFromJson({
        ...base,
        stable: { mode: 'manual', path: absolute('osu'), songsPath: 'relative' },
      }),
    ).toBeNull();
    expect(localSourceSettingsFromJson({ ...base, stable: { mode: 'sometimes' } })).toBeNull();
    expect(localSourceSettingsFromJson({ version: 1, stable: { mode: 'auto' } })).toBeNull();
  });

  it('keeps only what the mode uses', () => {
    expect(
      localSourceSettingsFromJson({
        version: 1,
        stable: { mode: 'auto', path: absolute('ignored'), songsPath: absolute('ignored') },
        lazer: { mode: 'manual', path: absolute('lazer'), extra: true },
      }),
    ).toEqual({ stable: { mode: 'auto' }, lazer: { mode: 'manual', path: absolute('lazer') } });
  });

  it('writes only what each mode uses', async () => {
    const settings = {
      stable: { mode: 'auto', path: absolute('old'), songsPath: absolute('songs'), extra: 1 },
      lazer: { mode: 'off', path: absolute('lazer') },
      extra: true,
    } as unknown as LocalSourceSettings;
    await writeLocalSourceSettings(file, settings);
    expect(JSON.parse(await readFile(file, 'utf-8'))).toEqual({
      version: 1,
      stable: { mode: 'auto' },
      lazer: { mode: 'off' },
    });
    expect(await readLocalSourceSettings(file)).toEqual({
      stable: { mode: 'auto' },
      lazer: { mode: 'off' },
    });
  });

  it('writes its own version whatever the settings object carries', async () => {
    const settings = {
      version: 2,
      stable: { mode: 'off' },
      lazer: { mode: 'auto' },
    } as unknown as LocalSourceSettings;
    await writeLocalSourceSettings(file, settings);
    expect(JSON.parse(await readFile(file, 'utf-8')).version).toBe(1);
    expect(await readLocalSourceSettings(file)).toEqual({
      stable: { mode: 'off' },
      lazer: { mode: 'auto' },
    });
  });

  it('refuses to write malformed settings', async () => {
    await expect(
      writeLocalSourceSettings(file, { stable: { mode: 'manual' }, lazer: { mode: 'auto' } }),
    ).rejects.toThrow(/malformed/);
    expect(await listTree(root)).toEqual([]);
  });
});
