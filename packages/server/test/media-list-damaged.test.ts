import {
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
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

const file = (patch: object = {}) => ({
  origin: 'a.mov',
  converted: null,
  sounds: { tracks: [], mix: false },
  source: null,
  ...patch,
});
const link = (patch: object): string => listOf({ links: { [LINK]: { ...record, ...patch } } });

/** What every release since v0.1.0 may have written: which fields may be missing, and which be null. */
describe('a sound list', () => {
  const origin = { title: 'Artist - Title [Normal]', source: 'stable' };
  it.each([
    ['a link with no mark of a shared copy', link({})],
    ['a link to a copy that was there before', link({ copyShared: true })],
    ['a link made again after its copy', link({ copyShared: false })],
    ['a link to a video of a beatmap', link({ beatmapVideo: origin })],
    [
      'a link of unknown length, with two sound tracks',
      link({ durationMs: null, sounds: { tracks: [0, 2], mix: true } }),
    ],
    [
      'files kept, converted and of a beatmap',
      listOf({
        files: {
          [PLAIN]: file(),
          ['1'.repeat(64)]: file({
            converted: 'HEVC HDR MOV → H.264 SDR MP4',
            source: { bytes: 5, head: 'h', tail: 't', options: 'balanced full' },
          }),
          ['2'.repeat(64)]: file({ beatmapVideo: { ...origin, source: 'imported' } }),
        },
      }),
    ],
    ['files seen missing', listOf({ missingSince: { ['3'.repeat(64)]: 1_700_000_000_000 } })],
  ])('has only the file nothing uses removed: %s', async (_name, text) => {
    await writeFile(list(), text);
    expect(await removed()).toEqual([PLAIN]);
  });

  it('is what the registry writes itself', async () => {
    await change();
    expect(await removed()).toEqual([COPY, PLAIN]);
  });

  it('is not needed where there never was one', async () => {
    expect(await removed()).toEqual([COPY, PLAIN]);
  });
});

/** Nothing goes, and the reason is told for each file nothing else names. */
async function expectKept(note: string | RegExp): Promise<void> {
  await writeFile(path.join(folder, 'names.json'), JSON.stringify({ ['e'.repeat(64)]: 'gone' }));
  expect(await removed()).toEqual([]);
  const { kept } = await library().unusedFiles([]);
  expect(kept.find((entry) => entry.sha256 === PLAIN)?.note).toMatch(note);
  await library().forgetLongMissing();
  expect(await readFile(path.join(folder, 'names.json'), 'utf8')).toContain('gone');
}

/** Each part of these is lost to the next change of the list, so the file is set aside by it. */
const UNREADABLE: [string, string][] = [
  ['cut short', listOf().slice(0, 120)],
  ['empty', ''],
  ['overwritten with zeros', '\0'.repeat(400)],
  ['another file', '{}'],
  ['of no whole version', listOf({ version: 1.5 })],
  ['of version 0', listOf({ version: 0 })],
  ['without links', listOf({ links: undefined })],
  ['with no links but null', listOf({ links: null })],
  ['with links in a row', listOf({ links: [{ key: LINK, copy: COPY }] })],
  ['with links under another name', listOf({ links: undefined, linked: { [LINK]: record } })],
  ['without files', listOf({ files: undefined })],
];

describe.each([
  ...UNREADABLE,
  ['with a link that is null', listOf({ links: { [LINK]: null } })],
  ['with a link under an odd key', listOf({ links: { ['link-1']: record } })],
  ['with a copy that is an object', link({ copy: { sha256: COPY } })],
  ['with a copy that is cut', link({ copy: COPY.slice(1) })],
  ['with no copy', link({ copy: undefined })],
  ['with an odd mark of a shared copy', link({ copyShared: 'yes' })],
  ['with a link of an odd kind', link({ type: 'exe' })],
  ['with a link of odd sounds', link({ sounds: 'all' })],
  ['with a link of an odd length', link({ durationMs: '1' })],
  ['with a link of no time', link({ linkedAt: 'yesterday' })],
  ['with a link of an odd beatmap', link({ beatmapVideo: { title: 'a', source: 'web' } })],
  ['with a file that is null', listOf({ files: { [PLAIN]: null } })],
  ['with a file of no conversion', listOf({ files: { [PLAIN]: file({ converted: undefined }) } })],
  [
    'with a file of an odd source',
    listOf({ files: { [PLAIN]: file({ source: { bytes: 1, options: 'x' } }) } }),
  ],
  ['with an odd time', listOf({ missingSince: { [PLAIN]: 'now' } })],
  ['with times in a row', listOf({ missingSince: [] })],
])('a list %s', (_name, text) => {
  it('has nothing cleaned up, and says why', async () => {
    await writeFile(list(), text);
    await expectKept(
      /^The list of media files, media\.json, is damaged, .* move it from the assets folder .* link those files again\.$/,
    );
    expect(await readFile(list(), 'utf8')).toBe(text);
  });
});

it.each(UNREADABLE)(
  'a list %s has nothing cleaned up once it was set aside either',
  async (_name, text) => {
    await writeFile(list(), text);
    await change();
    const aside = (await readdir(folder)).find((name) => name.startsWith('media.json.'))!;
    expect(await readFile(path.join(folder, aside), 'utf8')).toBe(text);
    await expectKept(aside);
  },
);

it.each([
  'media.json.version-2-1700000000000-abcdef',
  'media.json.damaged-1700000000000-abcdef',
  'media.json.bak',
])(
  'nothing is cleaned up while %s lies beside a sound list, until it is moved away',
  async (name) => {
    await writeFile(list(), listOf());
    await writeFile(path.join(folder, name), '');
    await expectKept(name);
    const { kept } = await library().unusedFiles([]);
    expect(kept[0]?.note).toContain('move it to another folder');
    await rm(path.join(folder, name));
    expect(await removed()).toEqual([PLAIN]);
  },
);

it('a temporary file of the list itself does not count as an earlier one', async () => {
  await writeFile(list(), listOf());
  await writeFile(path.join(folder, `media.json.${randomUUID()}.tmp`), '');
  expect(await removed()).toEqual([PLAIN]);
});

it('nothing is cleaned up while the list cannot be read', async () => {
  await mkdir(list());
  await expectKept(/could not be read/);
  expect((await stat(list())).isDirectory()).toBe(true);
});

it('nothing is cleaned up, nor written, while the list is a link to a drive that is not there', async () => {
  await symlink(path.join(root, 'unplugged', 'media.json'), list(), 'junction');
  await expectKept(/could not be read/);
  await expect(change()).rejects.toMatchObject({ code: 'INTERNAL' });
  expect((await lstat(list())).isSymbolicLink()).toBe(true);
});
