/**
 * A layout preset larger than a layout preset may be is refused before anything is written: the
 * library does not list such a file and an import refuses it, so writing it would lose it.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAYOUT_PRESET_LIMITS } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { writeLayoutPresetArchive } from '../src/layout-presets/archive.ts';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** A layout preset whose file is over the limit (a field the checker would refuse pads it). */
function tooLarge(): LayoutPreset {
  const layoutPreset = sampleLayoutPreset();
  return { ...layoutPreset, padding: 'x'.repeat(LAYOUT_PRESET_LIMITS.jsonBytes) } as LayoutPreset;
}

const REFUSAL =
  /^This layout preset is too large to (save|export) \(\d+\.\d MB; at most 24 MB\)\.$/;

describe('a layout preset over the size limit', () => {
  it('is not saved, and nothing is written', async () => {
    const folder = path.join(root, 'presets');
    const store = new LayoutPresetStore(
      () => folder,
      () => {},
    );
    await expect(store.save(null, tooLarge())).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringMatching(REFUSAL),
    });
    await expect(readdir(folder)).rejects.toMatchObject({ code: 'ENOENT' });
    // One within the limit is saved as before.
    const saved = await store.save(null, sampleLayoutPreset());
    expect((await store.list()).map((stored) => stored.id)).toEqual([saved.id]);
  });

  it('is not exported, and no file is made', async () => {
    const file = path.join(root, 'out.ordlayout');
    await expect(
      writeLayoutPresetArchive(file, tooLarge(), () => {
        throw new Error('no file is packed');
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringMatching(REFUSAL) });
    expect(await readdir(root)).toEqual([]);
  });
});
