import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OrdError } from '../src/errors.ts';
import { listEntries, openZip } from '../src/fs/zip.ts';
import { extractArchive } from '../src/import/extract.ts';
import { DEFAULT_IMPORT_LIMITS } from '../src/model/limits.ts';
import { makeTempRoot, makeZip, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

const MIB = 1024 * 1024;

/**
 * An archive whose directory lists `copies` entries that all point at the one local header of a
 * deflate stream of `zeros` bytes of zeros, each claiming `claimed` packed bytes (the file is
 * padded to hold them), so that the sizes alone look like an ordinary archive.
 */
function sharedStream(copies: number, zeros: number, claimed: number): Buffer {
  const single = makeZip([{ name: 'a0.bin', data: Buffer.alloc(zeros), deflate: true }]);
  const end = single.length - 22;
  const centralStart = single.readUInt32LE(end + 16);
  const record = single.subarray(centralStart, end);
  const local = single.subarray(0, centralStart);
  const padding = Buffer.alloc(Math.max(0, claimed - local.length));
  const records: Buffer[] = [];
  for (let i = 0; i < copies; i++) {
    const copy = Buffer.from(record);
    copy.writeUInt32LE(claimed, 20);
    copy.write(`a${i}.bin`, 46);
    records.push(copy);
  }
  const central = Buffer.concat(records);
  const tail = Buffer.alloc(22);
  tail.writeUInt32LE(0x06054b50, 0);
  tail.writeUInt16LE(copies, 8);
  tail.writeUInt16LE(copies, 10);
  tail.writeUInt32LE(central.length, 12);
  tail.writeUInt32LE(local.length + padding.length, 16);
  return Buffer.concat([local, padding, central, tail]);
}

describe('archives whose entries share bytes', () => {
  it('are refused when extracted, though the claimed sizes pass the ratio check', async () => {
    const file = path.join(root, 'shared.osz');
    // 5 x 20 MiB of zeros from one 20 KB stream, each entry claiming 1.2 MB packed: 17 times.
    await writeFile(file, sharedStream(5, 20 * MIB, 1_200_000));
    const dest = path.join(root, 'out');
    await mkdir(dest);
    const failure = await extractArchive(file, dest, DEFAULT_IMPORT_LIMITS).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(OrdError);
    expect((failure as OrdError).code).toBe('INVALID_ARCHIVE');
    expect((failure as OrdError).message).toMatch(/overlap/);
  });

  it('are refused by the listing the other archive kinds use', async () => {
    const file = path.join(root, 'shared.zip');
    await writeFile(file, sharedStream(2, 1000, 5000));
    const zip = await openZip(file);
    try {
      await expect(
        listEntries(zip, 10, (problem) => new OrdError('INVALID_ARCHIVE', problem)),
      ).rejects.toThrow(/overlap/);
    } finally {
      zip.close();
    }
  });

  it('are not mistaken for an ordinary archive of several files', async () => {
    const file = path.join(root, 'plain.zip');
    await writeFile(
      file,
      makeZip([
        { name: 'a.txt', data: 'one', deflate: true },
        { name: 'dir/', data: '' },
        { name: 'b.txt', data: 'two' },
        { name: 'c.txt', data: 'x'.repeat(5000), deflate: true },
      ]),
    );
    const zip = await openZip(file);
    try {
      const entries = await listEntries(
        zip,
        10,
        (problem) => new OrdError('INVALID_ARCHIVE', problem),
      );
      expect(entries).toHaveLength(4);
    } finally {
      zip.close();
    }
  });
});
