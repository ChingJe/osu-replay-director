import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solidPng } from '../../../test-support/images.ts';
import { isValidRequest } from '../src/ipc/dispatcher.ts';
import { checkThumbnailPng, createThumbnailHandlers } from '../src/handlers/thumbnail-handlers.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-thumbnail-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function setup(saveAs: string | null) {
  const showSaveDialog = vi.fn(async () => saveAs);
  return { showSaveDialog, handlers: createThumbnailHandlers({ showSaveDialog }) };
}

const PNG = solidPng(1280, 720, [10, 20, 30, 255]);

describe('thumbnail.save', () => {
  it('writes the PNG where the user chose, offering a safe name', async () => {
    const { handlers, showSaveDialog } = setup(path.join(root, 'cover'));
    const saved = await handlers['thumbnail.save']({ png: PNG.slice().buffer, name: 'A/B: C?' });
    expect(saved).toEqual({ fileName: 'cover.png', bytes: PNG.length });
    expect(showSaveDialog).toHaveBeenCalledWith(
      {
        title: 'Export the thumbnail',
        defaultPath: 'AB C.png',
        filters: [{ name: 'PNG pictures', extensions: ['png'] }],
        properties: ['showOverwriteConfirmation'],
      },
      'export-thumbnail',
    );
    // Compared as bytes: a deep comparison of a 3.6 MB array takes longer than the test's limit.
    expect(Buffer.from(PNG).equals(await readFile(path.join(root, 'cover.png')))).toBe(true);
  });

  it('writes nothing when the dialog is cancelled', async () => {
    const { handlers } = setup(null);
    expect(await handlers['thumbnail.save']({ png: PNG.slice().buffer, name: 'x' })).toBeNull();
  });

  it('says that the folder cannot be reached', async () => {
    const { handlers } = setup(path.join(root, 'gone', 'cover.png'));
    await expect(
      handlers['thumbnail.save']({ png: PNG.slice().buffer, name: 'x' }),
    ).rejects.toMatchObject({
      code: 'FOLDER_UNREACHABLE',
      message: expect.stringMatching(/the thumbnail was not saved/),
    });
  });

  it('does not replace a file the dialog did not ask about', async () => {
    await writeFile(path.join(root, 'cover.png'), 'kept');
    const { handlers } = setup(path.join(root, 'cover'));
    await expect(
      handlers['thumbnail.save']({ png: PNG.slice().buffer, name: 'x' }),
    ).rejects.toThrow(/already there/);
    expect(await readFile(path.join(root, 'cover.png'), 'utf8')).toBe('kept');
  });

  // A link to a file needs a right on Windows that a test does not have.
  it.skipIf(process.platform === 'win32')('never writes through a link', async () => {
    const elsewhere = path.join(root, 'elsewhere.png');
    await writeFile(elsewhere, 'kept');
    await symlink(elsewhere, path.join(root, 'cover.png'));
    const { handlers } = setup(path.join(root, 'cover.png'));
    await handlers['thumbnail.save']({ png: PNG.slice().buffer, name: 'x' });
    expect(await readFile(elsewhere, 'utf8')).toBe('kept');
    expect(Buffer.from(PNG).equals(await readFile(path.join(root, 'cover.png')))).toBe(true);
  });

  it('refuses bytes that are not a PNG of a thumbnail size, before any dialog', async () => {
    const { handlers, showSaveDialog } = setup(path.join(root, 'cover.png'));
    const broken = PNG.slice();
    broken[40] = broken[40]! ^ 0xff;
    for (const bytes of [
      solidPng(1280, 721, [0, 0, 0, 255]),
      solidPng(640, 360, [0, 0, 0, 255]),
      broken,
      new TextEncoder().encode('not a picture'),
    ]) {
      expect(() => checkThumbnailPng(bytes)).toThrow();
      await expect(
        handlers['thumbnail.save']({ png: bytes.slice().buffer, name: 'x' }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(showSaveDialog).not.toHaveBeenCalled();
    expect(() => checkThumbnailPng(solidPng(1920, 1080, [0, 0, 0, 255]))).not.toThrow();
  });

  it('takes a 4K thumbnail larger than a picture of a video may be, up to its own limit', () => {
    // A 3840×2160 PNG with 21 MB of an ancillary chunk after its header.
    const big = withChunk(solidPng(3840, 2160, [1, 2, 3, 255]), 'prVt', 21 * 1024 * 1024);
    expect(big.length).toBeGreaterThan(20 * 1024 * 1024);
    expect(() => checkThumbnailPng(big)).not.toThrow();
    const tooBig = new Uint8Array(64 * 1024 * 1024 + 1);
    tooBig.set(PNG);
    expect(() => checkThumbnailPng(tooBig)).toThrow(/larger than 64 MB/);
  });

  it('refuses bytes after the end of the PNG, saying why', () => {
    const trailing = new Uint8Array(PNG.length + 3);
    trailing.set(PNG);
    expect(() => checkThumbnailPng(trailing)).toThrow(/data after the end/);
    expect(() => checkThumbnailPng(solidPng(640, 360, [0, 0, 0, 255]))).toThrow(/640×360/);
    const broken = PNG.slice();
    broken[40] = broken[40]! ^ 0xff;
    expect(() => checkThumbnailPng(broken)).toThrow(/damaged/);
  });

  it('takes only bytes and a name to offer', () => {
    const png = PNG.slice().buffer;
    expect(isValidRequest('thumbnail.save', { png, name: 'x' })).toBe(true);
    expect(isValidRequest('thumbnail.save', { png: new Uint8Array(PNG), name: 'x' })).toBe(true);
    expect(isValidRequest('thumbnail.save', { png, name: '' })).toBe(false);
    expect(isValidRequest('thumbnail.save', { png, name: 'x'.repeat(201) })).toBe(false);
    expect(isValidRequest('thumbnail.save', { png, name: 'a\0b' })).toBe(false);
    expect(isValidRequest('thumbnail.save', { png: new ArrayBuffer(0), name: 'x' })).toBe(false);
    expect(isValidRequest('thumbnail.save', { png: 'bytes', name: 'x' })).toBe(false);
    expect(isValidRequest('thumbnail.save', { png, name: 'x', path: '/tmp/x.png' })).toBe(false);
  });
});

/** `png` with a chunk of `type` holding `length` zero bytes after its header (IHDR). */
function withChunk(png: Uint8Array, type: string, length: number): Uint8Array {
  const at = 8 + 8 + 13 + 4;
  const chunk = new Uint8Array(12 + length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, length);
  chunk.set(new TextEncoder().encode(type), 4);
  view.setUint32(8 + length, crc32(chunk.subarray(4, 8 + length)));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, at));
  out.set(chunk, at);
  out.set(png.subarray(at), at + chunk.length);
  return out;
}
