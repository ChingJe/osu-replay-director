import { open as openFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OrdError } from '../src/errors.ts';
import {
  ZipStream,
  openZip,
  readDirectory,
  readEntryBytes,
  streamEntryToFile,
} from '../src/fs/zip.ts';
import { makeTempRoot, makeZip, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

const refused = (problem: string) => new OrdError('INVALID_ARCHIVE', problem);

async function open(entries: Parameters<typeof makeZip>[0]) {
  const file = path.join(root, 'a.zip');
  await writeFile(file, makeZip(entries));
  return openZip(file);
}

describe('the directory and the entries of a zip archive', () => {
  it('lists every entry as the format checks see it, and stops past the limit it is given', async () => {
    const zip = await open([
      { name: 'a.txt', data: 'abc', deflate: true },
      { name: 'b/', data: '' },
    ]);
    try {
      const { entries, byName } = await readDirectory(zip, 2, refused);
      expect(entries.map((e) => [e.name, e.kind, e.size])).toEqual([
        ['a.txt', 'file', 3],
        ['b/', 'directory', 0],
      ]);
      expect([...byName.keys()]).toEqual(['a.txt', 'b/']);
    } finally {
      zip.close();
    }
    const again = await open([
      { name: 'a', data: '1' },
      { name: 'b', data: '2' },
      { name: 'c', data: '3' },
    ]);
    try {
      await expect(readDirectory(again, 2, refused)).rejects.toThrow(
        'the file has more than 2 entries',
      );
    } finally {
      again.close();
    }
  });

  it('reads the bytes of an entry up to a limit', async () => {
    const zip = await open([{ name: 'a.txt', data: 'hello' }]);
    try {
      const { byName } = await readDirectory(zip, 1, refused);
      const entry = byName.get('a.txt')!;
      expect((await readEntryBytes(zip, entry, 5, refused)).toString()).toBe('hello');
      await expect(readEntryBytes(zip, entry, 4, refused)).rejects.toThrow(
        'a file in it is larger than it may be',
      );
    } finally {
      zip.close();
    }
  });

  it('writes an entry only to a file that does not exist yet, and only up to a limit', async () => {
    const zip = await open([{ name: 'a.txt', data: 'hello' }]);
    try {
      const entry = (await readDirectory(zip, 1, refused)).byName.get('a.txt')!;
      const place = path.join(root, 'out.bin');
      const streamed = await streamEntryToFile(zip, entry, 5, place, refused);
      expect(streamed.length).toBe(5);
      await expect(streamEntryToFile(zip, entry, 5, place, refused)).rejects.toMatchObject({
        code: 'EEXIST',
      });
      await expect(
        streamEntryToFile(zip, entry, 4, path.join(root, 'other.bin'), refused),
      ).rejects.toThrow('a file in it is larger than it may be');
      expect((await streamEntryToFile(zip, entry, 5, null, refused)).length).toBe(5);
    } finally {
      zip.close();
    }
  });
});

describe('an entry written deflated', () => {
  /** The compression method of the one entry of an archive written with `options`. */
  async function methodOf(options?: Parameters<ZipStream['addDeflated']>[2]): Promise<number> {
    const file = path.join(root, 'w.zip');
    const handle = await openFile(file, 'w');
    try {
      const zip = new ZipStream(handle);
      await zip.addDeflated('blank.bin', new Uint8Array(1 << 20), options);
      await zip.finish('test');
    } finally {
      await handle.close();
    }
    return (await readFile(file)).readUInt16LE(8);
  }

  it('is deflated however small it packs, unless the writer asks to keep it readable', async () => {
    expect(await methodOf()).toBe(8);
    expect(await methodOf({ storeOverRatio: true })).toBe(0);
  });
});
