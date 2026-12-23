import { chmod, mkdir, readFile, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_LIMITS, LAYOUT_PRESET_LIMITS } from '@ord/core';
import {
  SVG_FILE,
  makeGif,
  makePng,
  makeWebpContainer,
  solidPng,
} from '../../../test-support/images.ts';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { aacConfig, makeMp4, makeWebm } from '../../../test-support/videos.ts';
import { TINY_PNG, TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { checkImage } from '../src/assets/image-check.ts';
import { LayoutPresetStore } from '../src/layout-presets/store.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { gate } from '../../../test-support/gate.ts';

let root: string;
let folder: string;
let inUse: string[];
/** How much later than the system's time the library thinks it is, ms. */
let later: number;
const MINUTE = 60 * 1000;

const PICTURES = ['png', 'jpeg', 'webp', 'gif'] as const;
const VIDEOS = ['mp4', 'webm', 'mov', 'mkv'] as const;
const PALETTE = [
  [0, 0, 0, 255],
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
] as const;

function library(): AssetLibrary {
  return new AssetLibrary({
    folder: () => folder,
    inUse: async () => inUse,
    now: () => Date.now() + later,
  });
}

/** Makes `file` look `ms` old. */
async function age(file: string, ms: number): Promise<void> {
  const then = new Date(Date.now() - ms);
  await utimes(file, then, then);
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
  // Files added in a test are past the time they are kept for anyway, unless a test says not.
  later = 11 * MINUTE;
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

  it('takes the tiny PNG the layout preset tests pack', async () => {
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
    expect(added).toEqual({
      sha256,
      type: 'png',
      name: 'My logo.png',
      bytes: png.length,
      lastUsedMs: expect.any(Number),
      durationMs: null,
    });
    expect(new Uint8Array(await readFile(path.join(folder, `${sha256}.png`)))).toEqual(png);
    expect(await assets.list()).toEqual([added]);
    // No temporary file is left beside it.
    expect((await readdir(folder)).sort()).toEqual([`${sha256}.png`, 'names.json'].sort());
  });

  it('tells how long each file plays: a video, a counted animation, nothing for stills and loops', async () => {
    const assets = library();
    const frames = [
      { pixels: (x: number) => x, delayMs: 50 },
      { pixels: (_x: number, y: number) => y + 2, delayMs: 80 },
    ];
    const once = makeGif(2, 2, PALETTE, frames, null);
    const thrice = makeGif(2, 2, PALETTE, frames, 2);
    const forever = makeGif(2, 2, PALETTE, frames, 0);
    const webp = makeWebpContainer(4, 4, [100, 200], 2);
    const lengths = async (name: string, bytes: Uint8Array): Promise<number | null> =>
      (await assets.addFile(await file(name, bytes), PICTURES)).durationMs;
    expect(await lengths('once.gif', once)).toBe(130);
    expect(await lengths('thrice.gif', thrice)).toBe(390);
    expect(await lengths('forever.gif', forever)).toBeNull();
    expect(await lengths('two.webp', webp)).toBe(600);
    expect(await lengths('still.png', solidPng(2, 2, [1, 2, 3, 255]))).toBeNull();
    // The listing tells the same, for files added before.
    const listed = new Map((await assets.list()).map((asset) => [asset.name, asset.durationMs]));
    expect(listed.get('thrice.gif')).toBe(390);
    expect(listed.get('two.webp')).toBe(600);
  });

  it('keeps one file for one content, under the name it was first added with', async () => {
    const gif = makeGif(2, 2, PALETTE, [
      { pixels: (x) => x, delayMs: 50 },
      { pixels: (_x, y) => y + 2, delayMs: 80 },
    ]);
    const assets = library();
    const first = await assets.addFile(await file('a.gif', gif), PICTURES);
    const again = await assets.addFile(await file('b.gif', gif), PICTURES);
    // Added again, it counts as used just now: only that differs.
    expect({ ...again, lastUsedMs: 0 }).toEqual({ ...first, lastUsedMs: 0 });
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
      message: expect.stringMatching(/larger than 128 MB/),
    });
    await expect(library().addFile(path.join(root, 'missing.png'), PICTURES)).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    expect(await library().list()).toEqual([]);
  });

  it('adds MP4 and WebM videos once their container passed, leaving no temporary file', async () => {
    const mp4 = makeMp4({ samples: [{ size: 20, duration: 40, key: true }] });
    const webm = makeWebm({ frames: [{ time: 0, key: true, size: 20 }] });
    const assets = library();
    const added = await assets.addFile(await file('clip.mp4', mp4), VIDEOS);
    expect(added).toEqual({
      sha256: sha256Hex(mp4),
      type: 'mp4',
      name: 'clip.mp4',
      bytes: mp4.length,
      lastUsedMs: expect.any(Number),
      durationMs: 40,
    });
    expect(new Uint8Array(await readFile(path.join(folder, `${sha256Hex(mp4)}.mp4`)))).toEqual(mp4);
    // A WebM named as an MP4 is a WebM; the same file again is kept once.
    await expect(assets.addFile(await file('other.mp4', webm), VIDEOS)).resolves.toMatchObject({
      type: 'webm',
    });
    await expect(assets.addFile(await file('again.mp4', mp4), VIDEOS)).resolves.toEqual({
      ...added,
      lastUsedMs: expect.any(Number),
    });
    expect((await readdir(folder)).sort()).toEqual(
      [`${sha256Hex(mp4)}.mp4`, `${sha256Hex(webm)}.webm`, 'names.json'].sort(),
    );
  });

  it('adds videos larger than its reading window, read a part at a time', async () => {
    const samples = Array.from({ length: 300 }, (_, index) => ({
      size: 3000,
      duration: 40,
      key: index % 25 === 0,
    }));
    const mp4 = makeMp4({ samples, moovLast: true, audio: 'mp4a' });
    const webm = makeWebm({
      frames: samples.map((sample, index) => ({ time: index * 40, key: sample.key, size: 3000 })),
      perCluster: 25,
    });
    const assets = library();
    await expect(assets.addFile(await file('long.mp4', mp4), VIDEOS)).resolves.toMatchObject({
      type: 'mp4',
      bytes: mp4.length,
    });
    await expect(assets.addFile(await file('long.webm', webm), VIDEOS)).resolves.toMatchObject({
      type: 'webm',
      bytes: webm.length,
    });
  });

  it('adds a MOV, a Matroska file and an M4A as the kind their tracks make them', async () => {
    const samples = Array.from({ length: 8 }, (_, index) => ({
      size: 40,
      duration: 40,
      key: index % 4 === 0,
    }));
    const mov = makeMp4({ samples, brand: 'qt  ' });
    const mkv = makeWebm({
      docType: 'matroska',
      frames: samples.map((sample, index) => ({ time: index * 40, key: sample.key, size: 40 })),
    });
    const m4a = makeMp4({
      samples,
      videoless: true,
      sounds: [
        {
          entry: 'mp4a',
          channels: 2,
          sampleRate: 48_000,
          esds: { objectType: 0x40, config: aacConfig(2, 48_000, 2) },
          packets: 8,
        },
      ],
    });
    const assets = library();
    const any = ['mp4', 'webm', 'mov', 'mkv', 'm4a'] as const;
    await expect(assets.addFile(await file('clip.mov', mov), any)).resolves.toMatchObject({
      type: 'mov',
    });
    await expect(assets.addFile(await file('clip.mkv', mkv), any)).resolves.toMatchObject({
      type: 'mkv',
    });
    await expect(assets.addFile(await file('song.m4a', m4a), any)).resolves.toMatchObject({
      type: 'm4a',
    });
    // Each is a kind the request must ask for.
    await expect(
      assets.addFile(await file('again.mov', mov), ['mp4', 'webm']),
    ).rejects.toMatchObject({
      message: 'A MOV file cannot be used here.',
    });
    await expect(assets.addFile(await file('again.m4a', m4a), VIDEOS)).rejects.toMatchObject({
      message: 'A M4A file cannot be used here.',
    });
  });

  it('refuses videos that are damaged, of other codecs, beyond the limits or not asked for', async () => {
    const assets = library();
    const refusal = (
      name: string,
      bytes: Uint8Array,
      types: readonly ('mp4' | 'webm' | 'mov' | 'mkv' | 'png')[] = VIDEOS,
    ) => file(name, bytes).then((target) => assets.addFile(target, types));
    const sample = [{ size: 20, duration: 40, key: true }];
    await expect(
      refusal('h265.mp4', makeMp4({ codec: 'hvc1', samples: sample })),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/converted/),
    });
    // A recording cut short in its movie box (it comes last) cannot be read.
    const cut = makeMp4({ samples: sample, moovLast: true });
    await expect(refusal('cut.mp4', cut.subarray(0, cut.length >> 1))).rejects.toMatchObject({
      message: expect.stringMatching(/damaged/),
    });
    await expect(
      refusal('wide.mp4', makeMp4({ samples: sample, width: 4000 })),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/3840 pixels/),
    });
    await expect(refusal('clip.mp4', makeMp4({ samples: sample }), ['png'])).rejects.toMatchObject({
      message: 'A MP4 file cannot be used here.',
    });
    await expect(refusal('notes.mp4', new TextEncoder().encode('just text'))).rejects.toMatchObject(
      {
        message: expect.stringMatching(/nor an MP4, MOV, WebM or Matroska video/),
      },
    );
    expect((await readdir(folder)).filter((name) => !name.endsWith('.json'))).toEqual([]);
  });

  it('refuses what the index of the file cannot be made of, and a sound that has to be converted', async () => {
    const assets = library();
    const refusal = (name: string, bytes: Uint8Array) =>
      file(name, bytes).then((target) => assets.addFile(target, VIDEOS));
    const samples = Array.from({ length: 4 }, (_, index) => ({
      size: 40,
      duration: 40,
      key: index === 0,
    }));
    // A frame beyond the end of a file that is cut short in its frames (its movie box comes first).
    const whole = makeMp4({ samples });
    await expect(refusal('cut.mp4', whole.subarray(0, whole.length - 5))).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/outside the file|damaged/),
    });
    // A first frame that is a key frame but not an IDR picture: a decoder cannot start there.
    await expect(
      refusal(
        'open.mp4',
        makeMp4({
          samples: [{ size: 40, duration: 40, key: true, idr: false }, ...samples.slice(1)],
        }),
      ),
    ).rejects.toThrow(/does not start with a picture/);
    // A video with no frame.
    await expect(refusal('empty.mp4', makeMp4({ samples: [] }))).rejects.toThrow(
      /video has no frames/,
    );
    // The picture is fine, a sound track would have to be converted: the whole file is refused.
    const ac3 = makeMp4({
      samples,
      sounds: [{ entry: 'ac-3', channels: 2, sampleRate: 48_000, packets: 4 }],
    });
    await expect(refusal('film.mp4', ac3)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/converted/),
    });
    // HE-AAC is converted too: a decoder may give its core rate, and it is not played as that.
    const heAac = makeMp4({
      samples,
      sounds: [
        {
          entry: 'mp4a',
          channels: 2,
          sampleRate: 48_000,
          esds: { objectType: 0x40, config: aacConfig(5, 48_000, 2) },
          packets: 4,
        },
      ],
    });
    await expect(refusal('he.mp4', heAac)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
      message: expect.stringMatching(/HE-AAC.*converted/),
    });
    expect((await readdir(folder)).filter((name) => !name.endsWith('.json'))).toEqual([]);
  });

  it('removes only the unused files the user was shown when asked to', async () => {
    const assets = library();
    const add = async (n: number) =>
      (await assets.addFile(await file(`${n}.png`, solidPng(1, n, [n, 0, 0, 255])), PICTURES))
        .sha256;
    const [shown, later, used] = [await add(1), await add(2), await add(3)];
    inUse = [used];
    const listed = (await assets.unusedFiles([])).files;
    expect(listed.map((entry) => entry.sha256).sort()).toEqual([shown, later].sort());
    // A file that came into use since the list was made stays, though the user named it.
    inUse = [used, shown];
    expect((await assets.removeUnused([], discard, [shown, later, used])).removed).toBe(1);
    expect((await assets.list()).map((asset) => asset.sha256).sort()).toEqual([shown, used].sort());
    // A file not in the list is not removed, however unused it is.
    inUse = [];
    expect((await assets.removeUnused([], discard, [shown])).removed).toBe(1);
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([used]);
  });

  it('tells when each file was last added or put to use', async () => {
    const assets = library();
    const added = await assets.addFile(
      await file('a.png', solidPng(1, 1, [1, 0, 0, 255])),
      PICTURES,
    );
    const past = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await utimes(
      path.join(
        folder,
        (await readdir(folder)).find((name) => name.endsWith('.png'))!,
      ),
      past,
      past,
    );
    expect((await assets.list())[0]!.lastUsedMs).toBe(Math.floor(past.getTime()));
    // Taken by a project or layout preset: it counts as used just now.
    expect(await assets.files.claim(added, added.bytes)).toBe(true);
    expect((await assets.list())[0]!.lastUsedMs).toBeGreaterThan(
      past.getTime() + 24 * 60 * 60 * 1000,
    );
  });

  it('removes only the files nothing uses: kept by the caller, a layout preset or the queue', async () => {
    const assets = library();
    const add = async (n: number) =>
      (await assets.addFile(await file(`${n}.png`, solidPng(1, n, [n, 0, 0, 255])), PICTURES))
        .sha256;
    const [kept, inPreset, unused] = [await add(1), await add(2), await add(3)];
    inUse = [inPreset];
    // What would be removed is told first, by the same rule.
    const size = (await assets.list()).find((asset) => asset.sha256 === unused)!.bytes;
    expect((await assets.unusedFiles([kept])).files).toEqual([
      { sha256: unused, name: '3.png', bytes: size, linked: false },
    ]);
    expect((await assets.unusedFiles([kept, unused])).files).toEqual([]);
    expect((await assets.removeUnused([kept], discard)).removed).toBe(1);
    expect((await assets.unusedFiles([kept])).files).toEqual([]);
    expect((await assets.list()).map((asset) => asset.sha256).sort()).toEqual(
      [kept, inPreset].sort(),
    );
    expect(await readdir(folder)).not.toContain(`${unused}.png`);
    const names = JSON.parse(await readFile(path.join(folder, 'names.json'), 'utf8'));
    // The name of the one that went stays for a while: it can come back from the trash.
    expect(Object.keys(names).sort()).toEqual([kept, inPreset, unused].sort());
  });

  it('lists nothing for a folder that is not there, and leaves other files alone', async () => {
    expect(await library().list()).toEqual([]);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'notes.txt'), 'x');
    await writeFile(path.join(folder, `${'a'.repeat(64)}.exe`), 'x');
    expect(await library().list()).toEqual([]);
    expect((await library().removeUnused([], discard)).removed).toBe(0);
    expect((await readdir(folder)).length).toBe(2);
  });

  it('keeps a file added or used in the last ten minutes, even when nothing refers to it', async () => {
    const assets = library();
    const png = await file('a.png', solidPng(1, 1, [9, 9, 9, 255]));
    const { sha256 } = await assets.addFile(png, PICTURES);
    later = 9 * MINUTE;
    expect((await assets.unusedFiles([])).files).toEqual([]);
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    // Added again long after: it counts as just added.
    await age(path.join(folder, `${sha256}.png`), 60 * MINUTE);
    later = 0;
    await assets.addFile(png, PICTURES);
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    // Claimed (a layout preset saved with it): the same.
    await age(path.join(folder, `${sha256}.png`), 60 * MINUTE);
    expect(
      await assets.files.claim({ sha256, type: 'png' }, solidPng(1, 1, [9, 9, 9, 255]).length),
    ).toBe(true);
    expect((await assets.removeUnused([], discard)).removed).toBe(0);
    later = 11 * MINUTE;
    expect((await assets.removeUnused([], discard)).removed).toBe(1);
  });

  it('says why a file nothing uses is kept, and when it may go', async () => {
    const assets = library();
    const png = await file('a.png', solidPng(1, 1, [9, 9, 9, 255]));
    const { sha256 } = await assets.addFile(png, PICTURES);
    const used = await assets.addFile(
      await file('b.png', solidPng(1, 2, [9, 9, 9, 255])),
      PICTURES,
    );
    later = 4 * MINUTE;
    const kept = (await assets.unusedFiles([used.sha256])).kept;
    expect(kept.map((entry) => entry.reason).sort()).toEqual(['recent', 'used']);
    const fresh = kept.find((entry) => entry.sha256 === sha256);
    expect(fresh).toMatchObject({ reason: 'recent' });
    // Ten minutes after it was added, six from "now" (four minutes later than the real time).
    expect(fresh!.untilMs! - fresh!.sinceMs!).toBe(10 * MINUTE);
    expect(fresh!.untilMs! - (Date.now() + later)).toBeGreaterThan(5 * MINUTE);
    expect(fresh!.untilMs! - (Date.now() + later)).toBeLessThanOrEqual(6 * MINUTE);
    // What something names is kept as in use, with no end time.
    const both = (await assets.unusedFiles([used.sha256, sha256])).kept;
    expect(both.map((entry) => [entry.reason, entry.untilMs])).toEqual([
      ['used', null],
      ['used', null],
    ]);
    later = 11 * MINUTE;
    const after = await assets.unusedFiles([used.sha256]);
    expect(after.files.map((entry) => entry.sha256)).toEqual([sha256]);
    expect(after.kept.map((entry) => entry.sha256)).toEqual([used.sha256]);
  });

  it('removes nothing while something that adds files and refers to them is under way', async () => {
    const assets = library();
    const { sha256 } = await assets.addFile(
      await file('a.png', solidPng(2, 1, [1, 1, 1, 255])),
      PICTURES,
    );
    const order: string[] = [];
    // An import: the file is in the folder, the layout preset referring to it written a moment later.
    const imported = gate();
    const importing = assets.exclusive(async () => {
      await imported.wait;
      inUse = [sha256];
      order.push('import');
    });
    const removing = assets.removeUnused([], discard).then((removed) => {
      order.push('removal');
      return removed;
    });
    // The removal is asked for while the import still runs.
    await nextTurn();
    imported.release();
    await importing;
    expect(await removing).toEqual({ removed: 0 });
    expect(order).toEqual(['import', 'removal']);
    // An addition asked for during a removal waits for it, and is not removed.
    inUse = [];
    const again = solidPng(3, 1, [1, 1, 1, 255]);
    const removal = assets.removeUnused([], discard);
    const added = assets.addFile(await file('b.png', again), PICTURES);
    expect(await removal).toEqual({ removed: 1 });
    const { sha256: kept } = await added;
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([kept]);
  });

  it('removes nothing when what uses the files cannot be told', async () => {
    const failing = new AssetLibrary({
      folder: () => folder,
      inUse: async () => {
        throw new Error('A layout preset cannot be read.');
      },
      now: () => Date.now() + later,
    });
    await failing.addFile(await file('a.png', solidPng(1, 1, [1, 2, 3, 255])), PICTURES);
    await expect(failing.removeUnused([], discard)).rejects.toThrow(/cannot be read/);
    expect((await failing.list()).length).toBe(1);
  });

  it('removes the temporary files a crash left, once they are a day old', async () => {
    await mkdir(folder, { recursive: true });
    const hash = 'd'.repeat(64);
    const names = {
      importOld: `.ord-import-0123456789ab-${hash}`,
      importNew: `.ord-import-ba9876543210-${hash}`,
      writeOld: `${hash}.png.01234567-89ab-cdef-0123-456789abcdef.tmp`,
      namesOld: 'names.json.01234567-89ab-cdef-0123-456789abcdef.tmp',
      otherOld: 'notes.txt.01234567-89ab-cdef-0123-456789abcdef.tmp',
    };
    for (const name of Object.values(names)) await writeFile(path.join(folder, name), 'x');
    for (const name of [names.importOld, names.writeOld, names.namesOld, names.otherOld]) {
      await age(path.join(folder, name), 25 * 60 * MINUTE);
    }
    await age(path.join(folder, names.importNew), 23 * 60 * MINUTE);
    later = 0;
    await library().removeStaleTemporaries();
    expect((await readdir(folder)).sort()).toEqual([names.importNew, names.otherOld].sort());
    await age(path.join(folder, names.importNew), 25 * 60 * MINUTE);
    expect((await library().removeUnused([], discard)).removed).toBe(0);
    expect(await readdir(folder)).toEqual([names.otherOld]);
  });

  it('removes every leftover temporary file at startup, but not a fresh one later', async () => {
    await mkdir(folder, { recursive: true });
    const leftover = path.join(folder, `.ord-import-0123456789ab-${'d'.repeat(64)}`);
    await writeFile(leftover, 'x');
    later = 0;
    // The periodic rule: a file made moments ago is left alone, as an import may be writing it.
    await library().removeStaleTemporaries();
    expect(await readdir(folder)).toEqual([path.basename(leftover)]);
    // At startup nothing can be importing, so whatever an earlier run left goes, of any age.
    await library().removeAllTemporaries();
    expect(await readdir(folder)).toEqual([]);
  });

  it('is served as ord://asset/<sha256>, by the hash alone', async () => {
    const png = solidPng(2, 2, [0, 0, 0, 255]);
    const { sha256 } = await library().addFile(await file('x.png', png), PICTURES);
    const roots = {
      songs: root,
      skins: root,
      replays: root,
      assets: folder,
      pictures: path.join(folder, 'no-pictures'),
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

describe('the hashes the layout presets use', () => {
  const store = () =>
    new LayoutPresetStore(
      () => path.join(root, 'layout-presets'),
      () => {},
    );
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);

  it('are read from every layout preset file, one larger than a layout preset may be included', async () => {
    await mkdir(path.join(root, 'layout-presets'), { recursive: true });
    await writeFile(
      path.join(root, 'layout-presets', 'one.json'),
      `{"assets":[{"sha256":"${hashA}"}]}`,
    );
    // Larger than a layout preset may be, with a hash at its end (across the pieces it is read in).
    const padding = ' '.repeat(LAYOUT_PRESET_LIMITS.jsonBytes + 65_531);
    await writeFile(path.join(root, 'layout-presets', 'big.json'), `{${padding}"${hashB}"}`);
    expect([...(await store().hashes())].sort()).toEqual([hashA, hashB]);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'throw when a layout preset file cannot be read, so that nothing is taken as unused',
    async () => {
      await mkdir(path.join(root, 'layout-presets'), { recursive: true });
      const locked = path.join(root, 'layout-presets', 'locked.json');
      await writeFile(locked, `"${hashA}"`);
      await chmod(locked, 0o000);
      try {
        await expect(store().hashes()).rejects.toMatchObject({
          code: 'WRITE_FAILED',
          message: expect.stringContaining('locked.json'),
        });
      } finally {
        await chmod(locked, 0o600);
      }
    },
  );
});

it('says that the drive is full when a file cannot be written for it', async () => {
  const assets = library();
  const full = Object.assign(new Error('ENOSPC: write /secret'), { code: 'ENOSPC' });
  vi.spyOn(assets.files, 'claim').mockRejectedValue(full);
  const file = path.join(root, 'in.png');
  await writeFile(file, solidPng(4, 4, [1, 2, 3, 255]));
  await expect(assets.addFile(file, ['png'])).rejects.toMatchObject({
    code: 'NO_SPACE',
    message: 'The drive ran out of space; the file was not added.',
  });
});
