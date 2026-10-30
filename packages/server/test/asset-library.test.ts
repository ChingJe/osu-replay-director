import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMAGE_LIMITS, PROFILE_LIMITS } from '@ord/core';
import {
  SVG_FILE,
  makeGif,
  makePng,
  makeWebpContainer,
  solidPng,
} from '../../../test-support/images.ts';
import { sha256Hex } from '../../../test-support/profile-archives.ts';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/profiles.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { checkImage } from '../src/assets/image-check.ts';
import { ProfileStore } from '../src/profiles/store.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
let inUse: string[];

const PICTURES = ['png', 'jpeg', 'webp', 'gif'] as const;
const PALETTE = [
  [0, 0, 0, 255],
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
] as const;

function library(): AssetLibrary {
  return new AssetLibrary({ folder: () => folder, inUse: async () => inUse });
}

async function file(name: string, bytes: Uint8Array): Promise<string> {
  const target = path.join(root, name);
  await writeFile(target, bytes);
  return target;
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  inUse = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('checkImage', () => {
  it('inflates a PNG and takes it when its rows are all there', async () => {
    await expect(checkImage(solidPng(9, 4, [1, 2, 3, 255]))).resolves.toMatchObject({
      type: 'png',
      width: 9,
      height: 4,
    });
  });

  it('refuses a PNG whose pixels are missing, too many, of an unknown filter or not zlib', async () => {
    const rows = (filter: number, count: number) => {
      const raw = new Uint8Array(count * 9);
      for (let row = 0; row < count; row++) raw[row * 9] = filter;
      return raw;
    };
    const cases: [Uint8Array, RegExp][] = [
      [makePng(2, 2, () => [0, 0, 0, 0], { raw: rows(0, 1) }), /pixels are missing/],
      [makePng(2, 2, () => [0, 0, 0, 0], { raw: rows(0, 3) }), /too many pixels/],
      [makePng(2, 2, () => [0, 0, 0, 0], { raw: rows(5, 2) }), /unknown filter/],
    ];
    for (const [bytes, message] of cases) {
      await expect(checkImage(bytes)).rejects.toMatchObject({
        code: 'UNSUPPORTED_TYPE',
        message: expect.stringMatching(message),
      });
    }
    // Pixels that are no zlib stream at all.
    const garbled = makePng(2, 2, () => [0, 0, 0, 0], { idat: new Uint8Array(20).fill(0x41) });
    await expect(checkImage(garbled)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/do not inflate/),
    });
  });

  it('takes the tiny PNG the profile tests pack', async () => {
    expect(TINY_PNG).toEqual(solidPng(1, 1, [32, 96, 255, 255]));
    expect(sha256Hex(TINY_PNG)).toBe(TINY_PNG_SHA256);
    await expect(checkImage(TINY_PNG)).resolves.toMatchObject({ width: 1, height: 1 });
  });

  it('refuses SVG, and anything that is no picture, by its bytes', async () => {
    await expect(checkImage(SVG_FILE)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/not a PNG, JPEG, WebP or GIF/),
    });
  });
});

describe('the asset library', () => {
  it('adds a picture under its hash, with its name, and lists it', async () => {
    const png = solidPng(3, 3, [200, 10, 10, 255]);
    const assets = library();
    const added = await assets.addFile(await file('My logo.png', png), PICTURES);
    const sha256 = sha256Hex(png);
    expect(added).toEqual({ sha256, type: 'png', name: 'My logo.png', bytes: png.length });
    expect(new Uint8Array(await readFile(path.join(folder, `${sha256}.png`)))).toEqual(png);
    expect(await assets.list()).toEqual([added]);
    // No temporary file is left beside it.
    expect((await readdir(folder)).sort()).toEqual([`${sha256}.png`, 'names.json'].sort());
  });

  it('keeps one file for one content, under the name it was first added with', async () => {
    const gif = makeGif(2, 2, PALETTE, [
      { pixels: (x) => x, delayMs: 50 },
      { pixels: (_x, y) => y + 2, delayMs: 80 },
    ]);
    const assets = library();
    const first = await assets.addFile(await file('a.gif', gif), PICTURES);
    const again = await assets.addFile(await file('b.gif', gif), PICTURES);
    expect(again).toEqual(first);
    expect(first).toMatchObject({ type: 'gif', name: 'a.gif' });
    expect((await assets.list()).length).toBe(1);
  });

  it('decides the kind by the bytes, not the name, and only takes the kinds asked for', async () => {
    const gif = makeGif(1, 1, PALETTE, [{ pixels: () => 1, delayMs: 0 }]);
    const assets = library();
    await expect(assets.addFile(await file('looks.png', gif), PICTURES)).resolves.toMatchObject({
      type: 'gif',
      name: 'looks.png',
    });
    await expect(assets.addFile(await file('x.gif', gif), ['png'])).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
    });
    await expect(assets.addFile(await file('icon.png', SVG_FILE), PICTURES)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
    });
    // A WebP whose container is sound is taken (its pixels are decoded when drawn).
    await expect(
      assets.addFile(await file('still.webp', makeWebpContainer(4, 4)), PICTURES),
    ).resolves.toMatchObject({ type: 'webp' });
  });

  it('refuses a file larger than a picture may be before reading it all', async () => {
    const big = new Uint8Array(IMAGE_LIMITS.bytes + 1);
    big.set(solidPng(1, 1, [0, 0, 0, 255]));
    await expect(library().addFile(await file('big.png', big), PICTURES)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/larger than 20 MB/),
    });
    await expect(library().addFile(path.join(root, 'missing.png'), PICTURES)).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    expect(await library().list()).toEqual([]);
  });

  it('removes only the files nothing uses: kept by the caller, a profile or the queue', async () => {
    const assets = library();
    const add = async (n: number) =>
      (await assets.addFile(await file(`${n}.png`, solidPng(1, n, [n, 0, 0, 255])), PICTURES))
        .sha256;
    const [kept, profiled, unused] = [await add(1), await add(2), await add(3)];
    inUse = [profiled];
    expect(await assets.removeUnused([kept])).toBe(1);
    expect((await assets.list()).map((asset) => asset.sha256).sort()).toEqual(
      [kept, profiled].sort(),
    );
    expect(await readdir(folder)).not.toContain(`${unused}.png`);
    const names = JSON.parse(await readFile(path.join(folder, 'names.json'), 'utf8'));
    expect(Object.keys(names).sort()).toEqual([kept, profiled].sort());
  });

  it('lists nothing for a folder that is not there, and leaves other files alone', async () => {
    expect(await library().list()).toEqual([]);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'notes.txt'), 'x');
    await writeFile(path.join(folder, `${'a'.repeat(64)}.exe`), 'x');
    expect(await library().list()).toEqual([]);
    expect(await library().removeUnused([])).toBe(0);
    expect((await readdir(folder)).length).toBe(2);
  });

  it('is served as ord://asset/<sha256>, by the hash alone', async () => {
    const png = solidPng(2, 2, [0, 0, 0, 255]);
    const { sha256 } = await library().addFile(await file('x.png', png), PICTURES);
    const roots = {
      songs: root,
      skins: root,
      replays: root,
      assets: folder,
      builtinSkins: root,
      app: null,
      local: null,
    };
    const served = await resolveOrdUrl(`ord://asset/${sha256}`, roots);
    expect(served).toEqual({ ok: true, filePath: expect.stringMatching(/\.png$/) });
    for (const url of [
      `ord://asset/${sha256}.png`,
      `ord://asset/${sha256.toUpperCase()}`,
      `ord://asset/${'b'.repeat(64)}`,
      'ord://asset/names.json',
      `ord://asset/x/${sha256}`,
      'ord://asset/..%2F..%2Fsecret',
    ]) {
      expect((await resolveOrdUrl(url, roots)).ok, url).toBe(false);
    }
    const moving = { ...roots, importedUnavailable: () => true };
    expect(await resolveOrdUrl(`ord://asset/${sha256}`, moving)).toMatchObject({ status: 404 });
  });
});

describe('the hashes the style profiles use', () => {
  const store = () =>
    new ProfileStore(
      () => path.join(root, 'profiles'),
      () => {},
    );
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);

  it('are read from every profile file, one larger than a profile may be included', async () => {
    await mkdir(path.join(root, 'profiles'), { recursive: true });
    await writeFile(path.join(root, 'profiles', 'one.json'), `{"assets":[{"sha256":"${hashA}"}]}`);
    // Larger than a profile may be, with a hash at its end (across the pieces it is read in).
    const padding = ' '.repeat(PROFILE_LIMITS.jsonBytes + 65_531);
    await writeFile(path.join(root, 'profiles', 'big.json'), `{${padding}"${hashB}"}`);
    expect([...(await store().hashes())].sort()).toEqual([hashA, hashB]);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'throw when a profile file cannot be read, so that nothing is taken as unused',
    async () => {
      await mkdir(path.join(root, 'profiles'), { recursive: true });
      const locked = path.join(root, 'profiles', 'locked.json');
      await writeFile(locked, `"${hashA}"`);
      await chmod(locked, 0o000);
      try {
        await expect(store().hashes()).rejects.toMatchObject({ code: 'EACCES' });
      } finally {
        await chmod(locked, 0o600);
      }
    },
  );
});
