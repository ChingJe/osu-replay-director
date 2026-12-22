/** One field of `media.json` that is not whole: only that field is not used, and none is lost. */
import { mkdir, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AssetInfo } from '@ord/core';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { fingerprintOf } from '../src/media/link-registry.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';

const LINK = `link-${'a'.repeat(32)}`;
const OTHER_LINK = `link-${'b'.repeat(32)}`;
const COPY = 'c'.repeat(64);
const FILE = 'd'.repeat(64);
const OTHER = 'e'.repeat(64);
const TITLE = 'Artist - Title [Normal]';

let root: string;
let folder: string;
let original: string;
let print: Awaited<ReturnType<typeof fingerprintOf>>;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'assets');
  await mkdir(folder);
  for (const sha256 of [COPY, FILE, OTHER]) {
    const file = path.join(folder, `${sha256}.mp4`);
    await writeFile(file, 'x');
    await utimes(file, new Date(0), new Date(0));
  }
  original = path.join(root, 'take.mp4');
  await writeFile(original, 'the original');
  print = await fingerprintOf(original);
});
afterEach(() => removeTempRoot(root));

const file = (patch: object = {}) => ({
  origin: 'a.mov',
  converted: 'HEVC MOV → H.264 MP4',
  sounds: { tracks: [0], mix: false },
  source: { bytes: 5, head: 'h', tail: 't', options: 'balanced' },
  beatmapVideo: { title: TITLE, source: 'stable' },
  ...patch,
});
const link = (patch: object = {}) => ({
  ...print,
  path: original,
  name: 'take.mp4',
  type: 'mp4',
  durationMs: 1000,
  linkedAt: '2026-01-01T00:00:00.000Z',
  sounds: { tracks: [0], mix: false },
  copy: null,
  video: true,
  ...patch,
});

type Entries = Record<string, unknown>;
const listFile = (): string => path.join(folder, 'media.json');
const write = (files: Entries, links: Entries, more: object = {}): Promise<void> =>
  writeFile(
    listFile(),
    JSON.stringify({ format: 'osu-replay-director/media', version: 1, files, links, ...more }),
  );
const written = async () =>
  JSON.parse(await readFile(listFile(), 'utf8')) as { files: Entries; links: Entries };
/** A library as after a restart. */
const library = (): AssetLibrary =>
  new AssetLibrary({ folder: () => folder, inUse: () => Promise.resolve([]) });

async function listed(): Promise<Map<string, AssetInfo>> {
  return new Map((await library().list()).map((asset) => [asset.sha256, asset]));
}

/** A change of the list that has nothing to do with the damaged entry. */
const change = (): Promise<void> =>
  library().links.recordFile(COPY, {
    origin: 'copy.mp4',
    converted: null,
    sounds: { tracks: [], mix: false },
    source: null,
  });

const FILE_FIELDS: [string, unknown, object][] = [
  ['origin', 5, {}],
  ['converted', { from: 'MOV' }, { converted: undefined }],
  ['sounds', 'all', { sounds: undefined }],
  ['source', undefined, {}],
  ['source', { bytes: 'five' }, {}],
  ['beatmapVideo', { title: 5, source: 'stable' }, { beatmapVideo: undefined }],
  ['beatmapVideo', null, { beatmapVideo: undefined }],
];
const LINK_FIELDS: [string, unknown, object][] = [
  ['name', 7, { name: 'take.mp4' }],
  ['mtimeMs', 'today', {}],
  ['durationMs', '1000', { durationMs: null }],
  ['linkedAt', 'yesterday', { lastUsedMs: 0 }],
  ['sounds', { tracks: 'all' }, { sounds: undefined }],
  ['copy', COPY.slice(1), { copied: undefined }],
  ['copy', undefined, { copied: undefined }],
  ['beatmapVideo', { title: 5, source: 'stable' }, { beatmapVideo: undefined }],
];

describe('a field that is not whole', () => {
  it.each(FILE_FIELDS)('of a file, %s: %j, is read as none', async (field, value, change) => {
    await write({ [FILE]: file(), [OTHER]: file() }, { [LINK]: link() });
    const whole = await listed();
    await write({ [FILE]: file({ [field]: value }), [OTHER]: file() }, { [LINK]: link() });
    const assets = await listed();
    expect([...assets.keys()].sort()).toEqual([...whole.keys()].sort());
    expect(assets.get(OTHER)).toEqual(whole.get(OTHER));
    const name = field === 'beatmapVideo' ? `${FILE}.mp4` : TITLE;
    expect(assets.get(FILE)).toEqual({ ...whole.get(FILE), name, ...change });
    expect(await library().links.convertedFrom(file().source)).toBe(
      field === 'source' ? OTHER : FILE,
    );
  });

  it.each(LINK_FIELDS)('of a link, %s: %j, is read as none', async (field, value, change) => {
    const links = { [LINK]: link(), [OTHER_LINK]: link({ name: 'other.mp4' }) };
    await write({ [FILE]: file() }, links);
    const whole = await listed();
    await write({ [FILE]: file() }, { ...links, [LINK]: link({ [field]: value }) });
    const assets = await listed();
    expect([...assets.keys()].sort()).toEqual([...whole.keys()].sort());
    expect(assets.get(OTHER_LINK)).toEqual(whole.get(OTHER_LINK));
    expect(assets.get(LINK)).toEqual({ ...whole.get(LINK), ...change });
    expect((await library().links.look(LINK)).state).toBe('ok');
  });

  it.each([
    ...FILE_FIELDS.map(([field, value]) => ['files', FILE, field, value] as const),
    ...LINK_FIELDS.map(([field, value]) => ['links', LINK, field, value] as const),
    ['links', LINK, 'copyShared', 'yes'] as const,
    ['links', LINK, 'type', 'exe'] as const,
    ['links', LINK, 'later', { of: 'another version' }] as const,
  ])(
    'of %s stays in the file when the list is changed: %s %s %j',
    async (kind, key, field, value) => {
      const damaged = {
        files: { [FILE]: file(kind === 'files' ? { [field]: value } : {}) },
        links: { [LINK]: link(kind === 'links' ? { [field]: value } : {}) },
      };
      await write(damaged.files, damaged.links, { later: [1] });
      await change();
      await change();
      const now = await written();
      const before = JSON.parse(JSON.stringify(damaged)) as { files: Entries; links: Entries };
      expect(now).toMatchObject({ later: [1] });
      expect(now[kind][key]).toEqual(before[kind][key]);
      expect(await readdir(folder)).toContain('media.json');
      expect((await readdir(folder)).filter((name) => name.startsWith('media.json.'))).toEqual([]);
    },
  );

  it('has nothing cleaned up, also after a change of the list', async () => {
    await write({ [FILE]: file({ beatmapVideo: { title: 5 } }) }, {});
    for (let run = 0; run < 2; run++) {
      expect((await library().unusedFiles([])).files).toEqual([]);
      expect((await library().removeUnused([], discard)).removed).toBe(0);
      await change();
    }
  });

  it('gives way to a new value', async () => {
    await write({}, { [LINK]: link({ copy: 'cut', mtimeMs: 'today' }) });
    const { links } = library();
    await links.setCopy(LINK, COPY);
    await links.look(LINK);
    const { mtimeMs } = await stat(original);
    expect((await written()).links[LINK]).toEqual(link({ copy: COPY, copyShared: false, mtimeMs }));
  });

  it.each(FILE_FIELDS)(
    'is forgotten with its record, so the file is recorded anew: %s, %j',
    async (field, value) => {
      const assets = library();
      const { links } = assets;
      await write({ [FILE]: file({ [field]: value }) }, {});
      await links.forgetFiles([FILE]);
      const anew = {
        origin: '',
        converted: null,
        sounds: { tracks: [], mix: false },
        source: null,
      };
      await links.recordFile(FILE, anew);
      expect((await written()).files[FILE]).toEqual(anew);
      expect(await assets.whyNotCleaned()).toBeNull();
    },
  );

  it('does not make the copy of a link its own to remove', async () => {
    await write({}, { [LINK]: link({ copy: COPY, copyShared: 'yes' }) });
    await library().removeLink(LINK, discard);
    expect(await readdir(folder)).toContain(`${COPY}.mp4`);
  });
});
