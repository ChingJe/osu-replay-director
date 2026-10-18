import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DifficultyInfo } from '@ord/core';
import { META_VERSION, SongLibrary } from '../src/library/songs.ts';
import type { LibraryService } from '../src/index.ts';
import {
  importBytes,
  makeOsuFile,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  removeTempRoot,
} from './helpers.ts';
import type { LogEntry } from './helpers.ts';

let tempRoot: string;
let dataDir: string;
let logs: LogEntry[] = [];

/** meta.json as read back from disk; only the fields the tests touch are typed. */
type RawMeta = { difficulties: Record<string, unknown>[]; [key: string]: unknown };

async function open(): Promise<LibraryService> {
  const opened = await openTestLibrary(dataDir);
  logs = opened.logs;
  return opened.library;
}

async function importOk(library: LibraryService, fileName: string, archive: Buffer): Promise<void> {
  const result = await importBytes(library, tempRoot, fileName, archive);
  expect(result.ok).toBe(true);
}

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
});

afterEach(async () => {
  await removeTempRoot(tempRoot);
});

/** A valid `.osu` with the given line added to `[General]`. */
function osuFileWithGeneralLine(version: string, line: string | null): string {
  const base = makeOsuFile({ version });
  return line === null ? base : base.replace('[General]', `[General]\n${line}`);
}

const metaPathOf = (id: string): string => path.join(dataDir, 'songs', id, 'meta.json');

describe('previewTime in the beatmap set list', () => {
  const ARCHIVE = makeZip([
    { name: 'a.osu', data: osuFileWithGeneralLine('With', 'PreviewTime: 4321') },
    { name: 'b.osu', data: osuFileWithGeneralLine('Without', null) },
    { name: 'c.osu', data: osuFileWithGeneralLine('Unset', 'PreviewTime: -1') },
    { name: 'audio.mp3', data: 'audio' },
  ]);
  const previewTimes = (difficulties: DifficultyInfo[]): Record<string, unknown> =>
    Object.fromEntries(difficulties.map((entry) => [entry.version, entry.previewTime]));

  it('is taken from the .osu at import, -1 when the file sets none, and kept across restarts', async () => {
    const library = await open();
    await importOk(library, 'set.osz', ARCHIVE);
    const expected = { With: 4321, Without: -1, Unset: -1 };
    expect(previewTimes((await library.listBeatmapSets())[0]!.difficulties)).toEqual(expected);
    expect(previewTimes((await (await open()).listBeatmapSets())[0]!.difficulties)).toEqual(
      expected,
    );
  });
});

describe('meta.json', () => {
  const ARCHIVE = makeZip([
    { name: 'a.osu', data: osuFileWithGeneralLine('Only', 'PreviewTime: 4321') },
    { name: 'audio.mp3', data: 'audio' },
  ]);

  async function importAndReadMeta(): Promise<{ before: unknown; meta: RawMeta }> {
    const library = await open();
    await importOk(library, 'set.osz', ARCHIVE);
    const before = await library.listBeatmapSets();
    const meta = JSON.parse(await readFile(metaPathOf('set'), 'utf-8')) as RawMeta;
    expect(meta.metaVersion).toBe(META_VERSION);
    return { before, meta };
  }

  it('is used as stored when valid: a rescan does not happen on every start', async () => {
    const { meta } = await importAndReadMeta();
    meta.title = 'kept from meta.json';
    meta.difficulties[0]!.previewTime = 999;
    const marked = JSON.stringify(meta);
    await writeFile(metaPathOf('set'), marked);

    const sets = await (await open()).listBeatmapSets();
    expect(sets[0]!.title).toBe('kept from meta.json');
    expect(sets[0]!.difficulties[0]!.previewTime).toBe(999);
    expect(await readFile(metaPathOf('set'), 'utf-8')).toBe(marked);
  });

  it('is rebuilt when missing', async () => {
    const { before, meta } = await importAndReadMeta();
    await rm(metaPathOf('set'));
    expect(await (await open()).listBeatmapSets()).toEqual(before);
    expect(JSON.parse(await readFile(metaPathOf('set'), 'utf-8'))).toEqual(meta);
  });

  const corruptions: [string, (meta: RawMeta) => unknown][] = [
    ['empty', () => ''],
    ['not JSON', () => '{"metaVersion":'],
    ['JSON null', () => null],
    ['an array', () => []],
    ['of another version', (meta) => ({ ...meta, metaVersion: META_VERSION + 1 })],
    ['without a version', (meta) => ({ ...meta, metaVersion: undefined })],
    ['without difficulties', (meta) => ({ ...meta, difficulties: [] })],
    [
      'with difficulties that are not a list',
      (meta) => ({ ...meta, difficulties: { 0: meta.difficulties[0] } }),
    ],
    ['with a title that is not a string', (meta) => ({ ...meta, title: 5 })],
    ['with a null difficulty', (meta) => ({ ...meta, difficulties: [null] })],
    ['with a string difficulty', (meta) => ({ ...meta, difficulties: ['a.osu'] })],
    [
      'with a difficulty missing a field',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], previewTime: undefined }] }),
    ],
    [
      'with a number stored as a string',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], cs: '4' }] }),
    ],
    [
      'with a non-finite number',
      (meta) =>
        JSON.stringify({ ...meta, difficulties: [{ ...meta.difficulties[0], ar: 1 }] }).replace(
          '"ar":1',
          '"ar":1e999',
        ),
    ],
    [
      'naming a file that does not exist',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], filename: 'gone.osu' }] }),
    ],
    [
      'naming an audio file that does not exist',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], audio: '../../secret' }] }),
    ],
  ];

  it.each(corruptions)(
    'is rescanned when it is %s, without disturbing other sets',
    async (_label, corrupt) => {
      const library = await open();
      await importOk(library, 'set.osz', ARCHIVE);
      await importOk(library, 'other.osz', ARCHIVE);
      const before = await library.listBeatmapSets();
      const meta = JSON.parse(await readFile(metaPathOf('set'), 'utf-8')) as RawMeta;
      const corrupted = corrupt(meta);
      await writeFile(
        metaPathOf('set'),
        typeof corrupted === 'string' ? corrupted : JSON.stringify(corrupted),
      );

      const restarted = await open();
      expect(await restarted.listBeatmapSets()).toEqual(before);
      expect(JSON.parse(await readFile(metaPathOf('set'), 'utf-8'))).toEqual(meta);
      expect(logs).toEqual([]);
    },
  );

  it('only keeps the known fields', async () => {
    const { before, meta } = await importAndReadMeta();
    meta.extra = 'x';
    meta.difficulties[0]!.stars = 5;
    const text = JSON.stringify(meta).replace(
      '"difficulties":[{',
      '"difficulties":[{"__proto__":{"polluted":true},',
    );
    expect(text).toContain('__proto__');
    await writeFile(metaPathOf('set'), text);
    const sets = await (await open()).listBeatmapSets();
    expect(sets).toEqual(before);
    expect(Object.keys(sets[0]!.difficulties[0]!)).not.toContain('stars');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

// File modes do not stop root, and Windows ignores them, so these need a POSIX user account.
const describeWithFileModes =
  process.platform === 'win32' || process.getuid?.() === 0 ? describe.skip : describe;

describeWithFileModes('loading a library with a set that cannot be rescanned or saved', () => {
  const archive = (previewTime: number): Buffer =>
    makeZip([
      { name: 'a.osu', data: osuFileWithGeneralLine('Only', `PreviewTime: ${previewTime}`) },
      { name: 'audio.mp3', data: 'audio' },
    ]);

  /** Imports `good` and `bad`, then breaks the stored metadata of `bad` so it has to be rescanned. */
  async function importTwoAndBreakOne(): Promise<void> {
    const library = await open();
    await importOk(library, 'good.osz', archive(1111));
    await importOk(library, 'bad.osz', archive(2222));
    await writeFile(metaPathOf('bad'), '{broken');
  }

  async function listPreviewTimes(library: LibraryService): Promise<Record<string, number>> {
    const sets = await library.listBeatmapSets();
    return Object.fromEntries(sets.map((set) => [set.id, set.difficulties[0]!.previewTime]));
  }

  it('serves a rescanned set from memory when its meta.json cannot be written', async () => {
    await importTwoAndBreakOne();
    await chmod(metaPathOf('bad'), 0o444);

    const library = await open();
    expect(await listPreviewTimes(library)).toEqual({ good: 1111, bad: 2222 });
    expect(Object.keys((await library.beatmapSetManifest('bad')).files).sort()).toEqual([
      'a.osu',
      'audio.mp3',
    ]);
    expect(await readFile(metaPathOf('bad'), 'utf-8')).toBe('{broken');
    expect(logs).toMatchObject([{ level: 'warn', message: expect.stringContaining('"bad"') }]);

    const songs = new SongLibrary(path.join(dataDir, 'songs'));
    const problems = await songs.load();
    expect(problems).toMatchObject([{ setId: 'bad', kind: 'not-saved' }]);
    expect((problems[0]!.error as NodeJS.ErrnoException).code).toBe('EACCES');

    // Once the file is writable again the rescan is saved.
    await chmod(metaPathOf('bad'), 0o644);
    expect(await new SongLibrary(path.join(dataDir, 'songs')).load()).toEqual([]);
    expect(JSON.parse(await readFile(metaPathOf('bad'), 'utf-8')).metaVersion).toBe(META_VERSION);
  });

  it('leaves out a set whose files cannot be read and loads the others', async () => {
    await importTwoAndBreakOne();
    const osuPath = path.join(dataDir, 'songs', 'bad', 'a.osu');
    await chmod(osuPath, 0o000);

    const library = await open();
    expect(await listPreviewTimes(library)).toEqual({ good: 1111 });
    await expect(library.beatmapSetManifest('bad')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(logs).toMatchObject([{ level: 'warn', message: expect.stringContaining('"bad"') }]);

    // Nothing was lost: with the file readable again the set comes back.
    await chmod(osuPath, 0o644);
    expect(await listPreviewTimes(await open())).toEqual({ good: 1111, bad: 2222 });
  });

  it('leaves out a skin that cannot be read and loads the others', async () => {
    const library = await open();
    await importOk(
      library,
      'good.osk',
      makeZip([{ name: 'skin.ini', data: '[General]\nName: Good\n' }]),
    );
    await importOk(
      library,
      'bad.osk',
      makeZip([{ name: 'skin.ini', data: '[General]\nName: Bad\n' }]),
    );
    const iniPath = path.join(dataDir, 'skins', 'bad', 'skin.ini');
    await chmod(iniPath, 0o000);
    try {
      const restarted = await open();
      expect((await restarted.listSkins()).map((skin) => skin.id)).toEqual(['good']);
      expect(logs).toMatchObject([{ level: 'warn', message: expect.stringContaining('"bad"') }]);
    } finally {
      await chmod(iniPath, 0o644);
    }
  });
});
