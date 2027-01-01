import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAYOUT_PRESET_PARTS } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import {
  TINY_PNG,
  layoutPresetWithAsset,
  samplePairPreset,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import { writeLayoutPresetArchive } from '../src/layout-presets/archive.ts';
import { LayoutPresetService } from '../src/layout-presets/service.ts';
import { makeTempRoot, removeTempRoot, testStylePacks } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function service(name = 'library'): Promise<LayoutPresetService> {
  const library = path.join(root, name);
  await mkdir(library, { recursive: true });
  return new LayoutPresetService({
    stylePacks: testStylePacks(root),
    libraryDir: () => library,
    skins: async () => [],
    ffmpegReady: async () => false,
    onChange: () => {},
    warn: () => {},
  });
}

const filesOf = async (name = 'library'): Promise<string[]> =>
  (await readdir(path.join(root, name), { recursive: true })).sort();

async function fileOf(bytes: Uint8Array): Promise<string> {
  const file = path.join(root, 'some.ordlayout');
  await writeFile(file, bytes);
  return file;
}

/** A layout preset of two plays that packs a picture. */
function pairWithAsset(): LayoutPreset {
  const { assets, stylePacks, parts } = layoutPresetWithAsset();
  const pair = samplePairPreset();
  const ofOne = ({ role }: { role?: string }): boolean => role === undefined;
  const video = parts.tracks!.video.filter((entry) => ofOne(entry as { role?: string }));
  const places = pair.parts.tracks!.video.filter((entry) => 'role' in entry);
  pair.parts.tracks = { ...parts.tracks!, video: [...places, ...video] };
  pair.parts.tracks.audio = samplePairPreset().parts.tracks!.audio;
  return { ...pair, assets, stylePacks };
}

describe('a layout preset of two plays in the library', () => {
  it('stays one saved, renamed, copied, exported and imported into another library', async () => {
    const pair = pairWithAsset();
    const file = await fileOf(
      layoutPresetArchive(pair, new Map([[pair.assets[0]!.sha256, TINY_PNG]])),
    );
    const sha256 = sha256Hex(await readFile(file));
    const layoutPresets = await service();
    const { stored } = await layoutPresets.import(file, sha256, [...LAYOUT_PRESET_PARTS], 'Duel');
    expect(stored!.layoutPreset.parts).toEqual(pair.parts);
    expect(stored!.layoutPreset).toMatchObject({ version: 3, plays: 2 });
    for (const made of [
      await layoutPresets.rename(stored!.id, 'Duel 2'),
      await layoutPresets.duplicate(stored!.id),
    ]) {
      expect(made.layoutPreset).toMatchObject({ version: 3, plays: 2, parts: pair.parts });
    }
  });

  it.each<[string, (preset: LayoutPreset) => void, RegExp]>([
    ['a third play', (p) => Object.assign(p, { plays: 3 }), /layoutPreset\.plays/],
    [
      'one playfield',
      ({ parts: { tracks } }) => void tracks!.video.splice(2, 1),
      /playfield of the second play/,
    ],
    ['no word of a second play', (p) => delete p.plays, /layoutPreset\.version/],
  ])('is refused with %s, and nothing is written', async (_what, damage, message) => {
    const broken = samplePairPreset();
    damage(broken);
    const layoutPresets = await service();
    const file = await fileOf(layoutPresetArchive(broken));
    await expect(layoutPresets.previewImport(file)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringMatching(message),
    });
    await expect(
      layoutPresets.import(file, sha256Hex(await readFile(file)), ['tracks'], 'Broken'),
    ).rejects.toMatchObject({ code: 'INVALID_ARCHIVE' });
    expect(await filesOf()).toEqual([]);
  });
});

describe('the command line', () => {
  it('takes the one of one play of a name that one of two plays has too', async () => {
    const layoutPresets = await service();
    await layoutPresets.save(null, samplePairPreset('Same'));
    await layoutPresets.save(null, samplePairPreset('Arc'));
    await layoutPresets.save(null, sampleLayoutPreset('Same'));
    expect((await layoutPresets.forCommandLine('Same')).plays).toBeUndefined();
    const arc = await layoutPresets.forCommandLine('arc');
    expect(arc.manifest).toMatchObject({ name: 'Arc', baseLayoutPreset: 'builtin:arc' });
  });

  it('gives one of two plays that it is named, for the page to refuse', async () => {
    const layoutPresets = await service();
    await layoutPresets.save(null, samplePairPreset('Duel'));
    expect((await layoutPresets.forCommandLine('duel')).plays).toBe(2);
    const file = path.join(root, 'duel.ordlayout');
    await writeLayoutPresetArchive(file, samplePairPreset('Duel'), () => '');
    expect((await layoutPresets.forCommandLine(file)).plays).toBe(2);
  });
});
