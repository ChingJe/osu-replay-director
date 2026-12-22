import { mkdir, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';

const LINK = `link-${'a'.repeat(32)}`;
const COPY = 'c'.repeat(64);
const PLAIN = 'd'.repeat(64);
const DAY_MS = 86_400_000;

const record = {
  path: '/videos/take.mp4',
  name: 'take.mp4',
  bytes: 1,
  mtimeMs: 1,
  head: 'h',
  tail: 't',
  type: 'mp4',
  durationMs: 1000,
  linkedAt: '2026-01-01T00:00:00.000Z',
  sounds: { tracks: [], mix: false },
  copy: COPY,
  video: true,
};
const listOf = (more: object = {}): string =>
  JSON.stringify({
    format: 'osu-replay-director/media',
    version: 1,
    files: {},
    links: { [LINK]: record },
    ...more,
  });

let root: string;
let folder: string;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'assets');
  await mkdir(folder);
  for (const sha256 of [COPY, PLAIN]) {
    const file = path.join(folder, `${sha256}.mp4`);
    await writeFile(file, 'x');
    const old = new Date(Date.now() - 90 * DAY_MS);
    await utimes(file, old, old);
  }
});
afterEach(() => removeTempRoot(root));

/** A library as after a restart; a project uses the link. */
const library = (): AssetLibrary =>
  new AssetLibrary({ folder: () => folder, inUse: () => Promise.resolve([LINK]) });

const list = (): string => path.join(folder, 'media.json');
const videos = async (): Promise<string[]> =>
  (await readdir(folder)).filter((name) => name.endsWith('.mp4')).sort();

/** What a removal of the unused files takes; the list of them must say the same. */
async function removed(): Promise<string[]> {
  const before = await videos();
  const assets = library();
  const { files, kept } = await assets.unusedFiles([]);
  await assets.removeUnused([], discard);
  const after = await videos();
  const gone = before.filter((name) => !after.includes(name)).map((name) => name.slice(0, 64));
  expect(files.map((file) => file.sha256)).toEqual(gone);
  for (const name of after) {
    const sha256 = name.slice(0, 64);
    // The copy of a link that is known is listed as the link.
    if (sha256 !== COPY || kept.some((file) => file.sha256 === COPY)) {
      expect(kept.map((file) => file.sha256)).toContain(sha256);
    }
  }
  return gone;
}

/** The next change of the list: the damaged one is set aside and a new one is written. */
const change = (): Promise<void> =>
  library().links.recordFile(PLAIN, {
    origin: 'plain.mp4',
    converted: null,
    sounds: { tracks: [], mix: false },
    source: null,
  });

it('takes only the file nothing uses while the list is whole', async () => {
  await writeFile(list(), listOf());
  expect(await removed()).toEqual([PLAIN]);
});

describe.each([
  ['cut short', listOf().slice(0, 120)],
  ['empty', ''],
  ['overwritten with zeros', '\0'.repeat(400)],
  ['another file', '{}'],
])('a list that is %s', (_name, text) => {
  beforeEach(() => writeFile(list(), text));

  it('has no file removed, and says why', async () => {
    expect(await removed()).toEqual([]);
    const { kept } = await library().unusedFiles([]);
    for (const sha256 of [COPY, PLAIN]) {
      expect(kept.find((file) => file.sha256 === sha256)?.note).toMatch(/media\.json.*damaged/);
    }
  });

  it('has no file removed once it was set aside either', async () => {
    await change();
    const aside = (await readdir(folder)).find((name) => name.startsWith('media.json.damaged-'))!;
    expect(await removed()).toEqual([]);
    const { kept } = await library().unusedFiles([]);
    expect(kept.find((file) => file.sha256 === COPY)?.note).toContain(aside);
    expect(await readFile(path.join(folder, aside), 'utf8')).toBe(text);
  });

  it('is not set aside by the clean-up at startup', async () => {
    await writeFile(path.join(folder, 'names.json'), JSON.stringify({ ['e'.repeat(64)]: 'gone' }));
    await library().forgetLongMissing();
    expect(await readFile(list(), 'utf8')).toBe(text);
  });
});

describe.each([
  ['whose version is not one', listOf({ version: 1.5 })],
  ['of version 0', listOf({ version: 0 })],
  ['with links in another shape', listOf({ links: [{ key: LINK, copy: COPY }] })],
])('a list %s that can still be read', (_name, text) => {
  beforeEach(() => writeFile(list(), text));

  it('keeps the files it names', async () => {
    expect(await removed()).toEqual([PLAIN]);
  });

  it('keeps them once it was set aside', async () => {
    await change();
    expect(await removed()).toEqual([PLAIN]);
    expect(await removed()).toEqual([]);
  });
});

it('keeps the copy of a link whose record this version cannot read', async () => {
  await writeFile(list(), listOf({ links: { [LINK]: { ...record, sounds: 'all' } } }));
  expect(await removed()).toEqual([PLAIN]);
});

it('removes nothing while the list, or one set aside, cannot be read', async () => {
  await mkdir(list());
  expect(await removed()).toEqual([]);
  expect((await library().unusedFiles([])).kept[0]?.note).toMatch(/could not be read/);
  await mkdir(path.join(folder, 'media.json.damaged-1-abcdef'));
  expect(await removed()).toEqual([]);
  expect((await stat(list())).isDirectory()).toBe(true);
});
