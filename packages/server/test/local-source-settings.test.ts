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

  it('reads a missing file as automatic detection, and has both chosen again after a broken one but not a newer one', async () => {
    expect(await readLocalSourceSettings(file)).toEqual(defaultLocalSourceSettings());
    const lost = { mode: 'auto', chooseAgain: true };
    await writeFile(file, '{ not json');
    expect(await readLocalSourceSettings(file)).toEqual({ stable: lost, lazer: lost });
    await writeFile(
      file,
      JSON.stringify({ version: 2, stable: { mode: 'off' }, lazer: { mode: 'off' } }),
    );
    const found = { mode: 'auto' };
    const newer = { stable: found, lazer: found, newerFile: true };
    expect(await readLocalSourceSettings(file)).toEqual(newer);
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

  it('keeps the folders named by hand in every mode, and nothing else', async () => {
    const kept = {
      stable: { mode: 'auto', path: absolute('osu'), songsPath: absolute('songs') },
      lazer: { mode: 'off', path: absolute('lazer') },
    } as const;
    await writeLocalSourceSettings(file, {
      stable: { ...kept.stable, extra: 1 },
      lazer: kept.lazer,
      extra: true,
    } as unknown as LocalSourceSettings);
    expect(JSON.parse(await readFile(file, 'utf-8'))).toEqual({ version: 1, ...kept });
    expect(await readLocalSourceSettings(file)).toEqual(kept);
  });

  it('keeps the Songs folders found before, but for what is no absolute path', async () => {
    const auto = { stable: { mode: 'auto' }, lazer: { mode: 'auto' } } as const;
    const knownSongs = [absolute('songs'), absolute('more')];
    await writeLocalSourceSettings(file, { ...auto, knownSongs });
    expect(await readLocalSourceSettings(file)).toEqual({ ...auto, knownSongs });
    const parsed = (value: unknown) =>
      localSourceSettingsFromJson({ version: 1, ...auto, knownSongs: value });
    expect(parsed(['relative', 3, knownSongs[0]])).toEqual({
      ...auto,
      knownSongs: [knownSongs[0]],
    });
    for (const none of [undefined, null, 'songs', []]) expect(parsed(none)).toEqual(auto);
  });

  it('leaves out a folder that is not usable in a mode that does not read it', () => {
    expect(
      localSourceSettingsFromJson({
        version: 1,
        stable: { mode: 'auto', path: 'relative', songsPath: 3 },
        lazer: { mode: 'off', path: null },
      }),
    ).toEqual({ stable: { mode: 'auto' }, lazer: { mode: 'off' } });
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
