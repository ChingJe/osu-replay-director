/** The writers themselves refuse a file of a newer version, whatever their callers checked before. */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { writeLocalSourceSettings } from '../src/installs/settings.ts';
import { writeLibrarySetting } from '../src/library/library-setting.ts';
import { LinkRegistry } from '../src/media/link-registry.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const LINK = `link-${'a'.repeat(32)}`;
const COPY = 'c'.repeat(64);
const GONE = 'd'.repeat(64);

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

async function expectRefused(
  name: string,
  text: string,
  write: (file: string) => Promise<unknown>,
): Promise<void> {
  const file = path.join(root, name);
  await writeFile(file, text);
  await expect(write(file)).rejects.toMatchObject({ code: 'NEWER_VERSION' });
  expect(await readFile(file, 'utf8')).toBe(text);
  expect(await readdir(root)).toEqual([name]);
}

const sounds = { tracks: [], mix: false };

it.each<[string, (links: LinkRegistry) => Promise<unknown>]>([
  [
    'recordFile',
    (links) => links.recordFile(COPY, { origin: 'a.mp4', converted: null, sounds, source: null }),
  ],
  ['remove', (links) => links.remove(LINK)],
  ['setCopy', (links) => links.setCopy(LINK, COPY)],
  ['sweepMissing', (links) => links.sweepMissing(new Set([GONE]), 0)],
])('%s leaves a newer list of media files as it is', async (_name, change) => {
  const text = JSON.stringify({
    format: 'osu-replay-director/media',
    version: 2,
    links: { [LINK]: { copy: COPY } },
  });
  await expectRefused('media.json', text, () => change(new LinkRegistry({ folder: () => root })));
});

it('writeLibrarySetting leaves a newer file as it is', async () => {
  const text = JSON.stringify({ version: 2, libraryDir: '/videos/library' });
  await expectRefused('library.json', text, (file) =>
    writeLibrarySetting(file, { dir: null, movedFrom: null }),
  );
});

it('writeLocalSourceSettings leaves a newer file as it is', async () => {
  const text = JSON.stringify({ version: 2, stable: { folder: '/osu' } });
  await expectRefused('local-sources.json', text, (file) =>
    writeLocalSourceSettings(file, { stable: { mode: 'auto' }, lazer: { mode: 'off' } }),
  );
});
