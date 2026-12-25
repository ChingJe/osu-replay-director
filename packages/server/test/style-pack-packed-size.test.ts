/**
 * The size a style's files take packed, as the check of a folder works it out: the size of the
 * file the writer makes of them, also when the writer stores a file instead of deflating it.
 */
import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { framedPack } from '../../../test-support/style-packs.ts';
import { checkStyleTarget, folderProblemText } from '../src/index.ts';
import { packedBytesIfLarge, writeArchiveOf } from '../src/style-packs/write-archive.ts';
import { writeStyleFiles } from './style-folder-helpers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** A clear picture of `width` by `height` whose pixels are not compressed. */
function clearPicture(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = deflateSync(Buffer.alloc(height * (1 + width * 4)), { level: 0 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

it('is the size of the file the writer makes, with files it stores and files it deflates', async () => {
  const files = new Map<string, Uint8Array>([
    ['style.json', Buffer.from('{}')],
    ['fonts/a.woff2', randomBytes(1024 * 1024)],
    ...['a', 'b', 'c'].map((name): [string, Uint8Array] => [
      `images/${name}.png`,
      clearPicture(1900, 1080),
    ]),
  ]);
  const place = path.join(root, 'style.ordstyle');
  await writeArchiveOf(place, files);
  expect(packedBytesIfLarge(files)).toBe((await stat(place)).size);
});

it('refuses a folder whose clear pictures the writer stores, together too large', async () => {
  const { manifest, files } = framedPack();
  const spec = manifest as unknown as {
    assets: Record<string, unknown>;
    root: Record<string, unknown>[];
  };
  const pictures = ['a', 'b', 'c'].map((name) => ({
    name: `images/${name}.png`,
    data: clearPicture(1900, 1080),
  }));
  for (const [at, picture] of pictures.entries()) {
    spec.assets[`clear${at}`] = { file: picture.name };
    spec.root.push({ type: 'image', src: `clear${at}`, x: 0, y: 0, width: 10, height: 10 });
  }
  const folder = path.join(root, 'mine');
  await writeStyleFiles(folder, manifest, [...files, ...pictures]);
  const check = await checkStyleTarget(folder);
  expect(check.problems.map(folderProblemText).join('\n')).toMatch(
    /its files take 23\.\d MB packed, and a style may take 20 MB at most/,
  );
});
