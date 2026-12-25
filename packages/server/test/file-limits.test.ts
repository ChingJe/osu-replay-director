import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_SLIDER_POINTS, defaultSkinIni } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { MAX_BEATMAP_FILE_BYTES, MAX_SKIN_INI_BYTES } from '../src/model/limits.ts';
import { scanSkin } from '../src/model/skins.ts';
import { scanBeatmapSet } from '../src/model/songs.ts';
import { makeTempRoot, removeTempRoot, sampleOsuFile } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

/** Text of `bytes` bytes that is a comment for both parsers. */
const padding = (bytes: number): string => `// ${'x'.repeat(bytes)}\n`;

describe('the size of a beatmap file', () => {
  it('leaves a difficulty out when it is over the limit, and keeps the others', async () => {
    const dir = path.join(root, 'set');
    await mkdir(dir);
    const small = sampleOsuFile();
    await writeFile(path.join(dir, 'small.osu'), small);
    await writeFile(path.join(dir, 'big.osu'), small + padding(MAX_BEATMAP_FILE_BYTES));
    const scanned = await scanBeatmapSet(dir);
    expect(scanned?.meta.difficulties.map((d) => d.filename)).toEqual(['small.osu']);
  });

  it('leaves a difficulty out when its sliders have too many points', async () => {
    const dir = path.join(root, 'set');
    await mkdir(dir);
    const points = Array.from({ length: MAX_SLIDER_POINTS / 100 + 1 }, (_, i) => `${i % 2}:1`);
    const large = osuFile({ hitObjects: [`0,0,1000,2,0,C|${points.join('|')},1`] });
    await writeFile(path.join(dir, 'large.osu'), large);
    await writeFile(path.join(dir, 'small.osu'), sampleOsuFile());
    const scanned = await scanBeatmapSet(dir);
    expect(scanned?.meta.difficulties.map((d) => d.filename)).toEqual(['small.osu']);
  });

  it('finds no difficulty in a set whose only file is over the limit', async () => {
    const dir = path.join(root, 'set');
    await mkdir(dir);
    await writeFile(path.join(dir, 'big.osu'), sampleOsuFile() + padding(MAX_BEATMAP_FILE_BYTES));
    expect(await scanBeatmapSet(dir)).toBeNull();
  });
});

describe('the size of a skin.ini', () => {
  it('is read within the limit', async () => {
    const dir = path.join(root, 'skin');
    await mkdir(dir);
    await writeFile(path.join(dir, 'skin.ini'), `[General]\nName: Small\n${padding(1000)}`);
    expect((await scanSkin(dir, 'skin')).ini.general.name).toBe('Small');
  });

  it('is not parsed over the limit: the skin keeps the defaults and a warning is made', async () => {
    const dir = path.join(root, 'skin');
    await mkdir(dir);
    await writeFile(
      path.join(dir, 'skin.ini'),
      `[General]\nName: Big\n${padding(MAX_SKIN_INI_BYTES)}`,
    );
    const warnings: string[] = [];
    const manifest = await scanSkin(dir, 'skin', (message) => warnings.push(message));
    expect(manifest.ini).toEqual(defaultSkinIni());
    expect(manifest.files['skin.ini']).toBe('skin.ini');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/too large/);
  });
});
