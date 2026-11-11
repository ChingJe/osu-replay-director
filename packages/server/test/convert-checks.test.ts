import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

it('refuses a converted file that still carries a rotation tag, and removes it', async () => {
  const folder = path.join(root, 'assets');
  const rotated = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    media: {
      inspect: async (file) => {
        const found = await inProcessChecks.inspect(file);
        found.facts.video!.orientation = 5;
        return found;
      },
      index: inProcessChecks.index,
    },
  });
  const upright = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    media: inProcessChecks,
  });
  const make = async (name: string): Promise<string> => {
    const file = path.join(folder, name);
    await import('node:fs/promises').then(({ mkdir }) => mkdir(folder, { recursive: true }));
    await writeFile(file, makeMp4({ samples: [{ size: 30, duration: 40, key: true }] }));
    return file;
  };
  const first = await make('.ord-import-a.mp4');
  await expect(rotated.addConverted(first, 'clip.mp4', ['mp4'])).rejects.toMatchObject({
    code: 'UNSUPPORTED_TYPE',
    message: 'The converted file is still rotated.',
  });
  expect((await upright.list()).length).toBe(0);
  const second = await make('.ord-import-b.mp4');
  await expect(upright.addConverted(second, 'clip.mp4', ['mp4'])).resolves.toMatchObject({
    type: 'mp4',
  });
});
