import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { md5Hex } from '../../../test-support/hashes.ts';
import { fakeLazerIndex, lazerHash } from '../../../test-support/lazer-install.ts';
import { DirectoryListings } from '../src/directory-listings.ts';
import { resolveLazerFile } from '../src/installs/lazer/lazer-files.ts';
import {
  LazerIndex,
  LazerIndexFormatError,
  isSha256Hex,
  readLazerIndexFile,
} from '../src/installs/lazer/lazer-index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const SET = '0a7c4c5e-3b1f-4c55-9a51-111111111111';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function read(text: string) {
  const file = path.join(root, 'index.ndjson');
  await writeFile(file, text);
  return readLazerIndexFile(file);
}

describe('readLazerIndexFile', () => {
  it('keeps osu!standard difficulties with a .osu file, of sets not being deleted', async () => {
    const text = fakeLazerIndex({
      sets: [
        {
          id: SET.toUpperCase(),
          files: {
            'b.osu': 'second',
            'a.osu': 'first',
            'taiko.osu': 'drums',
            'Audio.MP3': 'audio',
            '../escape.png': 'escape',
            'sb/ok.png': 'ok',
          },
          beatmaps: [
            { osuFile: 'b.osu', title: 'Bee', difficultyName: 'B' },
            { osuFile: 'a.osu', title: 'Ay', difficultyName: 'A', audioFile: 'audio.mp3' },
            { osuFile: 'taiko.osu', ruleset: 'taiko' },
          ],
        },
        {
          id: '0b7c4c5e-3b1f-4c55-9a51-222222222222',
          files: { 'x.osu': 'x' },
          beatmaps: [{ osuFile: 'x.osu' }],
          deletePending: true,
        },
        {
          id: '0c7c4c5e-3b1f-4c55-9a51-333333333333',
          files: { 'x.osu': 'only taiko' },
          beatmaps: [{ osuFile: 'x.osu', ruleset: 'taiko' }],
        },
      ],
      skins: [
        { id: 'aa', name: 'With files', files: { 'skin.ini': '[General]' } },
        { id: 'bb', name: 'Built-in', files: {} },
      ],
      scores: [
        { id: 's1', replay: new Uint8Array([1]), beatmapMd5: 'A'.repeat(32) },
        { id: 's2', replay: new Uint8Array([1]) },
        { id: 's3', replay: new Uint8Array([2]), ruleset: 'mania' },
      ],
      // lazer names the .osu in another case than the set's file: matched case-insensitively.
    }).replace('"osuFile":"a.osu"', '"osuFile":"A.OSU"');
    const contents = await read(`${text}not json\n{"type":"mystery","id":"x"}\n`);
    expect(contents.helperVersion).toBe('fake');
    expect(contents.skippedLines).toBe(2);
    expect([...contents.sets.keys()]).toEqual([SET]);
    expect([...contents.skins.keys()]).toEqual(['aa']);
    expect(contents.scores).toEqual([
      { hash: lazerHash(new Uint8Array([1])), fileName: 'replay.osr', beatmapMd5: 'a'.repeat(32) },
    ]);

    const index = new LazerIndex(root, contents, new Map());
    const [set] = index.listBeatmapSets();
    // Named after the first difficulty in file name order, as every other set.
    expect(set).toMatchObject({ id: `lazer:${SET}`, title: 'Ay' });
    expect(set!.difficulties.map((d) => [d.filename, d.version, d.audio])).toEqual([
      ['a.osu', 'A', 'Audio.MP3'],
      ['b.osu', 'B', null],
    ]);
    // Unsafe names are not served.
    expect(Object.values(index.beatmapSetFiles(SET) ?? {})).not.toContain('../escape.png');
    expect(index.fileHash('songs', SET.toUpperCase(), 'SB/OK.png')).toBe(lazerHash('ok'));
    expect(index.fileHash('songs', SET, '../escape.png')).toBeNull();
    expect(index.fileHash('skins', SET, 'b.osu')).toBeNull();
  });

  it('takes the BPM and the date added from lazer', async () => {
    const text = fakeLazerIndex({
      sets: [
        {
          id: SET,
          files: { 'a.osu': 'first', 'b.osu': 'second', 'c.osu': 'third' },
          beatmaps: [{ osuFile: 'a.osu' }, { osuFile: 'b.osu' }, { osuFile: 'c.osu' }],
        },
      ],
    })
      .replace('"bpm":120', '"bpm":174.99999')
      // lazer stores 0 (or infinity, which the helper writes as 0) without a usable red line.
      .replace('"bpm":120', '"bpm":0');
    const index = new LazerIndex(root, await read(text), new Map());
    const [set] = index.listBeatmapSets();
    expect(set!.difficulties.map((d) => d.bpm)).toEqual([175, null, 120]);
    expect(set!.dateAdded).toBe(Date.UTC(2026, 0, 1));
    const undated = new LazerIndex(
      root,
      await read(text.replace(`"dateAdded":${Date.UTC(2026, 0, 1)}`, '"dateAdded":0')),
      new Map(),
    );
    expect(undated.listBeatmapSets()[0]!.dateAdded).toBeNull();
  });

  it('gives the online offset of a set to each of its difficulties', async () => {
    const files = { 'a.osu': 'first', 'b.osu': 'second' };
    const beatmaps = [{ osuFile: 'a.osu' }, { osuFile: 'b.osu' }];
    const offsetsOf = async (onlineOffsetMs: number) => {
      const other = { id: `${SET.slice(0, -1)}2`, files: { 'c.osu': 'third' } };
      const text = fakeLazerIndex({
        sets: [
          { id: SET, files, beatmaps, onlineOffsetMs },
          { ...other, beatmaps: [{ osuFile: 'c.osu' }] },
        ],
      });
      return new LazerIndex(root, await read(text), new Map()).onlineOffsets;
    };
    const [a, b] = [md5Hex('first'), md5Hex('second')];
    expect(await offsetsOf(16)).toEqual(
      new Map([
        [a, 16],
        [b, 16],
      ]),
    );
    for (const unusable of [0, 1001, 0.5]) expect((await offsetsOf(unusable)).size).toBe(0);
  });

  it('refuses an index without a header of the known format', async () => {
    await expect(read('')).rejects.toBeInstanceOf(LazerIndexFormatError);
    await expect(read('{"type":"set","id":"x"}\n')).rejects.toBeInstanceOf(LazerIndexFormatError);
    for (const format of [1, 3]) {
      await expect(read(`{"type":"header","format":${format}}\n`)).rejects.toBeInstanceOf(
        LazerIndexFormatError,
      );
    }
  });
});

describe('lazer file hashes', () => {
  it('takes only 64 lower-case hexadecimal digits as a hash', () => {
    expect(isSha256Hex('0123456789abcdef'.repeat(4))).toBe(true);
    for (const bad of [
      '0123456789ABCDEF'.repeat(4),
      '0123456789abcdef'.repeat(4).slice(1),
      `${'0123456789abcdef'.repeat(4)}0`,
      `../${'a'.repeat(61)}`,
      `${'a'.repeat(63)}/`,
      '',
    ]) {
      expect(isSha256Hex(bad), bad).toBe(false);
    }
  });

  it('never serves a file whose hash the index gives in another form', async () => {
    // An index whose hashes were not checked (the real index drops such entries).
    const index = {
      root,
      fileHash: () => `../../${'a'.repeat(58)}`,
      replayHash: () => 'A'.repeat(64),
    } as unknown as LazerIndex;
    const listings = new DirectoryListings();
    expect(await resolveLazerFile(index, 'songs', [SET, 'x.osu'], listings)).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(
      await resolveLazerFile(index, 'replays', [`${'0'.repeat(32)}.osr`], listings),
    ).toMatchObject({ ok: false, status: 403 });
  });
});
