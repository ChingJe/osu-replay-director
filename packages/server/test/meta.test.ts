import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, link, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DifficultyInfo } from '@ord/core';
import { META_VERSION, SongLibrary } from '../src/library/songs.ts';
import type { LibraryService } from '../src/index.ts';
import {
  importBytes,
  sampleOsuFile,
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
  const base = sampleOsuFile({ version });
  return line === null ? base : base.replace('[General]', `[General]\n${line}`);
}

const metaPathOf = (id: string): string => path.join(dataDir, 'songs', id, 'meta.json');

/**
 * A meta.json (or a list of sets) with its import dates left out. A meta.json rebuilt without
 * an older one to take the date from takes the folder's time instead, which is moments later
 * than the import's; {@link expectCloseDates} checks those.
 */
function withoutDates(value: unknown): unknown {
  const strip = (item: unknown): unknown => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    const { dateAdded: _date, ...rest } = item as Record<string, unknown>;
    return rest;
  };
  return Array.isArray(value) ? value.map(strip) : strip(value);
}

/** The import dates of `actual` (a meta.json or a list of sets) are within moments of `expected`'s. */
function expectCloseDates(actual: unknown, expected: unknown): void {
  const dates = (value: unknown): number[] =>
    (Array.isArray(value) ? value : [value]).map(
      (item) => (item as { dateAdded: number }).dateAdded,
    );
  const want = dates(expected);
  dates(actual).forEach((date, i) => {
    expect(typeof date).toBe('number');
    expect(Math.abs(date - want[i]!)).toBeLessThan(10_000);
  });
}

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

describe('the MD5 of each difficulty', () => {
  it('is the MD5 of the .osu file bytes, in lower-case hex', async () => {
    const files = {
      'a.osu': osuFileWithGeneralLine('A', null),
      'b.osu': osuFileWithGeneralLine('B', 'PreviewTime: 1'),
    };
    const library = await open();
    await importOk(
      library,
      'set.osz',
      makeZip(Object.entries(files).map(([name, data]) => ({ name, data }))),
    );
    const md5Of = (text: string): string => createHash('md5').update(text, 'utf-8').digest('hex');
    const difficulties = (await library.listBeatmapSets())[0]!.difficulties;
    expect(difficulties.map((entry) => [entry.filename, entry.md5])).toEqual([
      ['a.osu', md5Of(files['a.osu'])],
      ['b.osu', md5Of(files['b.osu'])],
    ]);
    expect(md5Of(files['a.osu'])).toMatch(/^[0-9a-f]{32}$/);
  });

  it('is taken from the raw bytes, a byte order mark and bytes that are not UTF-8 included', async () => {
    // TextDecoder drops the BOM and replaces the stray 0xE9 byte: a digest of
    // the decoded text would differ from osu!'s.
    const text = osuFileWithGeneralLine('Raw', null).replace('Test Song', 'Caf\u00e9');
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'latin1')]);
    const library = await open();
    await importOk(library, 'set.osz', makeZip([{ name: 'raw.osu', data: bytes }]));
    const [set] = await library.listBeatmapSets();
    expect(set!.difficulties[0]!.md5).toBe(createHash('md5').update(bytes).digest('hex'));
    const decoded = new TextDecoder('utf-8').decode(bytes);
    expect(set!.difficulties[0]!.md5).not.toBe(createHash('md5').update(decoded).digest('hex'));
  });

  it('is added by rescanning a library saved by the previous meta.json version', async () => {
    const library = await open();
    await importOk(
      library,
      'set.osz',
      makeZip([{ name: 'a.osu', data: osuFileWithGeneralLine('Only', null) }]),
    );
    const current = JSON.parse(await readFile(metaPathOf('set'), 'utf-8')) as RawMeta;
    const expectedMd5 = current.difficulties[0]!.md5;
    // What version 1 wrote: the same fields without the MD5, and a title this
    // test can tell apart from a rescanned one.
    const { md5: _dropped, ...oldDifficulty } = current.difficulties[0]!;
    await writeFile(
      metaPathOf('set'),
      JSON.stringify({ ...current, metaVersion: 1, title: 'old', difficulties: [oldDifficulty] }),
    );

    const restarted = await open();
    const [set] = await restarted.listBeatmapSets();
    expect(set!.title).not.toBe('old');
    expect(set!.difficulties[0]!.md5).toBe(expectedMd5);
    const rewritten = JSON.parse(await readFile(metaPathOf('set'), 'utf-8')) as RawMeta;
    expect(rewritten.metaVersion).toBe(META_VERSION);
    expect(rewritten.difficulties[0]!.md5).toBe(expectedMd5);
    expect(logs).toEqual([]);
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

  it('changes its version whenever the stored fields change', async () => {
    // A library saved with other fields must be rescanned, which only happens
    // when META_VERSION differs: when this fails, raise META_VERSION and
    // update the expected fields together.
    const { meta } = await importAndReadMeta();
    expect({
      version: META_VERSION,
      set: Object.keys(meta).sort(),
      difficulty: Object.keys(meta.difficulties[0]!).sort(),
    }).toEqual({
      version: 3,
      set: ['artist', 'creator', 'dateAdded', 'difficulties', 'metaVersion', 'title'],
      difficulty: [
        'ar',
        'artist',
        'audio',
        'background',
        'bpm',
        'creator',
        'cs',
        'filename',
        'hp',
        'lengthMs',
        'md5',
        'objectCount',
        'od',
        'previewTime',
        'title',
        'version',
      ],
    });
  });

  it('is replaced in one step when rebuilt, never rewritten in place', async () => {
    // A hard link keeps the old file: an in-place write would change it too.
    const { meta } = await importAndReadMeta();
    await writeFile(metaPathOf('set'), '{broken');
    const oldLink = path.join(tempRoot, 'old-meta.json');
    await link(metaPathOf('set'), oldLink);
    await (await open()).listBeatmapSets();
    expect(withoutDates(JSON.parse(await readFile(metaPathOf('set'), 'utf-8')))).toEqual(
      withoutDates(meta),
    );
    expect(await readFile(oldLink, 'utf-8')).toBe('{broken');
  });

  it('leaves the temporary files it is saved through out of the set, and removes them', async () => {
    // What a crash while meta.json is saved leaves behind (see writeFileAtomic).
    await importAndReadMeta();
    const leftOver = path.join(
      dataDir,
      'songs',
      'set',
      'meta.json.0f8b4c1e-5a2d-4e3b-9c7a-1d2e3f4a5b6c.tmp',
    );
    await writeFile(leftOver, '{"half":');
    const library = await open();
    expect(Object.keys((await library.beatmapSetManifest('imported:set')).files).sort()).toEqual([
      'a.osu',
      'audio.mp3',
    ]);
    expect(existsSync(leftOver)).toBe(false);
  });

  it('is rebuilt when missing', async () => {
    const { before, meta } = await importAndReadMeta();
    await rm(metaPathOf('set'));
    const after = await (await open()).listBeatmapSets();
    expect(withoutDates(after)).toEqual(withoutDates(before));
    expectCloseDates(after, before);
    const rebuilt: unknown = JSON.parse(await readFile(metaPathOf('set'), 'utf-8'));
    expect(withoutDates(rebuilt)).toEqual(withoutDates(meta));
    expectCloseDates(rebuilt, meta);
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
      'without the MD5 of a difficulty (written before it was stored)',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], md5: undefined }] }),
    ],
    [
      'with an MD5 that is not lower-case hex',
      (meta) => ({
        ...meta,
        difficulties: [
          { ...meta.difficulties[0], md5: String(meta.difficulties[0]!.md5).toUpperCase() },
        ],
      }),
    ],
    [
      'with a BPM stored as a string',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], bpm: '120' }] }),
    ],
    [
      'without the BPM of a difficulty',
      (meta) => ({ ...meta, difficulties: [{ ...meta.difficulties[0], bpm: undefined }] }),
    ],
    ['with a date added that is not a number', (meta) => ({ ...meta, dateAdded: 'today' })],
    ['without a date added', (meta) => ({ ...meta, dateAdded: undefined })],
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
      const after = await restarted.listBeatmapSets();
      expect(withoutDates(after)).toEqual(withoutDates(before));
      expectCloseDates(after, before);
      const rebuilt: unknown = JSON.parse(await readFile(metaPathOf('set'), 'utf-8'));
      expect(withoutDates(rebuilt)).toEqual(withoutDates(meta));
      expectCloseDates(rebuilt, meta);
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
    return Object.fromEntries(
      sets.map((set) => [set.id.replace(/^imported:/, ''), set.difficulties[0]!.previewTime]),
    );
  }

  it('serves a rescanned set from memory when its meta.json cannot be written', async () => {
    await importTwoAndBreakOne();
    // meta.json is replaced through a new file next to it, which a read-only folder refuses.
    const setDir = path.dirname(metaPathOf('bad'));
    await chmod(setDir, 0o555);

    const library = await open();
    expect(await listPreviewTimes(library)).toEqual({ good: 1111, bad: 2222 });
    expect(Object.keys((await library.beatmapSetManifest('imported:bad')).files).sort()).toEqual([
      'a.osu',
      'audio.mp3',
    ]);
    expect(await readFile(metaPathOf('bad'), 'utf-8')).toBe('{broken');
    expect(logs).toMatchObject([{ level: 'warn', message: expect.stringContaining('"bad"') }]);

    const songs = new SongLibrary(path.join(dataDir, 'songs'));
    const problems = await songs.load();
    expect(problems).toMatchObject([{ setId: 'bad', kind: 'not-saved' }]);
    expect((problems[0]!.error as NodeJS.ErrnoException).code).toBe('EACCES');

    // Once the folder is writable again the rescan is saved.
    await chmod(setDir, 0o755);
    expect(await new SongLibrary(path.join(dataDir, 'songs')).load()).toEqual([]);
    expect(JSON.parse(await readFile(metaPathOf('bad'), 'utf-8')).metaVersion).toBe(META_VERSION);
  });

  it('leaves out a set whose files cannot be read and loads the others', async () => {
    await importTwoAndBreakOne();
    const osuPath = path.join(dataDir, 'songs', 'bad', 'a.osu');
    await chmod(osuPath, 0o000);

    const library = await open();
    expect(await listPreviewTimes(library)).toEqual({ good: 1111 });
    await expect(library.beatmapSetManifest('imported:bad')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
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
      expect((await restarted.listSkins()).map((skin) => skin.id)).toEqual(['imported:good']);
      expect(logs).toMatchObject([{ level: 'warn', message: expect.stringContaining('"bad"') }]);
    } finally {
      await chmod(iniPath, 0o644);
    }
  });
});
