/**
 * The website pictures projects keep: copied into the library, read by `ord://picture`, and kept
 * there while a project or an export names them.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { solidPng } from '../../../test-support/images.ts';
import { quietFor, settlesWithin, until } from '../../../test-support/timing.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import type { OrdRoots } from '../src/ord-url.ts';
import { ApiCache } from '../src/osu-api/cache.ts';
import { PictureStore } from '../src/osu-api/pictures.ts';
import { WebsitePictures } from '../src/projects/website-pictures.ts';
import { createAppServices } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { makeTempRoot, noKeychain, removeTempRoot } from './helpers.ts';
import { FakeWebsite } from './osu-api/fake-website.ts';

const PICTURE = solidPng(4, 4, [200, 40, 40, 255]);
const SHA256 = createHash('sha256').update(PICTURE).digest('hex');
const ADDRESS = 'https://a.ppy.sh/11?1700000000.png';
const GONE = 'https://a.ppy.sh/12?1700000000.png';
const AWAY = 'https://a.ppy.sh/13?1700000000.png';
const DAY = 24 * 3600_000;

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(() => removeTempRoot(root));

function stores() {
  const website = new FakeWebsite();
  website.on(`GET ${ADDRESS}`, { bytes: PICTURE, headers: {} });
  website.on(`GET ${GONE}`, { status: 404 });
  website.on(`GET ${AWAY}`, { status: 500 });
  const cacheDir = path.join(root, 'cache');
  const cached = path.join(cacheDir, 'pictures');
  const folder = path.join(root, 'website-pictures');
  const pictures = new PictureStore({
    folder: cached,
    cache: new ApiCache({ folder: cacheDir }),
    fetch: website.fetch,
  });
  const kept = new WebsitePictures({ folder: () => folder, pictures });
  return { website, cacheDir, cached, folder, pictures, kept };
}

const longAgo = (file: string) => {
  const old = (Date.now() - 61 * DAY) / 1000;
  return utimes(file, old, old);
};

const roots = (pictures: string, websitePictures: string): OrdRoots => ({
  songs: root,
  skins: root,
  replays: root,
  builtinSkins: root,
  assets: root,
  pictures,
  websitePictures,
  app: null,
  local: null,
});

/** A callback that stays unanswered until `answer`; `called` resolves once it has been called. */
function heldCallback<T = void>() {
  let answer!: (value: T) => void;
  let enter!: () => void;
  const answered = new Promise<T>((resolve) => (answer = resolve));
  const called = new Promise<void>((resolve) => (enter = resolve));
  const callback = () => {
    enter();
    return answered;
  };
  return { callback, called, answer };
}

describe('a picture a project keeps', () => {
  it('is copied into the library, and answered as a download is', async () => {
    const { kept, folder } = stores();
    expect(await kept.keep([ADDRESS, GONE, AWAY])).toEqual([SHA256, false, null]);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
    expect(await kept.bytes(SHA256)).toMatchObject({ type: 'png' });
    expect(await kept.bytes('a'.repeat(64))).toBeNull();
    await writeFile(path.join(folder, `${SHA256}.png`), 'other bytes');
    expect(await kept.bytes(SHA256)).toBeNull();
  });

  it('is still read by its hash once the cache is cleared, but not while the library moves', async () => {
    const { kept, cacheDir, cached, folder } = stores();
    await kept.keep([ADDRESS]);
    await rm(cacheDir, { recursive: true, force: true });
    const url = `ord://picture/${SHA256}`;
    const served = roots(cached, folder);
    expect(await resolveOrdUrl(url, served)).toMatchObject({ ok: true });
    expect(await resolveOrdUrl(`ord://picture/${'a'.repeat(64)}`, served)).toMatchObject({
      ok: false,
      status: 404,
    });
    const moving = { ...served, importedUnavailable: () => true };
    expect(await resolveOrdUrl(url, moving)).toMatchObject({ ok: false, status: 404 });
  });
});

describe('the cleaning of the kept pictures', () => {
  it('leaves a picture that was kept again, however old its file was', async () => {
    const { kept, folder } = stores();
    await kept.keep([ADDRESS]);
    await longAgo(path.join(folder, `${SHA256}.png`));
    await kept.keep([ADDRESS]);
    expect(await kept.prune(async () => [])).toBe(0);
  });

  it('counts the two months from the last cleaning that found the picture named', async () => {
    const { kept, folder } = stores();
    await kept.keep([ADDRESS]);
    await longAgo(path.join(folder, `${SHA256}.png`));
    const now = Date.now();
    expect(await kept.prune(async () => [SHA256], now)).toBe(0);
    expect(await kept.prune(async () => [], now + 59 * DAY)).toBe(0);
    expect(await kept.prune(async () => [], now + 61 * DAY)).toBe(1);
  });

  it('is over before a picture is copied, so that the copy stays', async () => {
    const { kept, folder } = stores();
    await kept.keep([ADDRESS]);
    await longAgo(path.join(folder, `${SHA256}.png`));
    const used = heldCallback<string[]>();
    const pruning = kept.prune(used.callback);
    const keeping = kept.keep([ADDRESS]);
    await used.called;
    expect(await settlesWithin(keeping, 200)).toBe(false);
    used.answer([]);
    expect(await pruning).toBe(1);
    expect(await keeping).toEqual([SHA256]);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('removes nothing when the library is another one once it was told what is named', async () => {
    const { folder, pictures } = stores();
    const other = path.join(root, 'other', 'website-pictures');
    let at = folder;
    const kept = new WebsitePictures({ folder: () => at, pictures });
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${SHA256}.png`), PICTURE);
    await longAgo(path.join(folder, `${SHA256}.png`));
    const moved = async () => {
      at = other;
      return [];
    };
    await expect(kept.prune(moved)).rejects.toThrow('The library folder changed.');
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });
});

describe('pictures a project file brings', () => {
  const nothing = async () => {};
  const fails = () => Promise.reject(new Error('the next step failed'));
  const OTHER = solidPng(4, 4, [40, 40, 200, 255]);
  const OTHER_SHA256 = createHash('sha256').update(OTHER).digest('hex');

  /** A file of `bytes` to be taken in as the picture of hash `sha256`. */
  async function brought(sha256: string, bytes: Uint8Array) {
    const file = path.join(root, `brought-${sha256.slice(0, 8)}`);
    await writeFile(file, bytes);
    return { sha256, type: 'png' as const, file };
  }

  it('are copied into the library under their hashes, and nothing is made without any', async () => {
    const { kept, folder } = stores();
    await kept.add([], nothing);
    expect(existsSync(folder)).toBe(false);
    await kept.add([await brought(SHA256, PICTURE), await brought(OTHER_SHA256, OTHER)], nothing);
    expect((await readdir(folder)).sort()).toEqual([`${SHA256}.png`, `${OTHER_SHA256}.png`].sort());
    expect(await kept.bytes(OTHER_SHA256)).toMatchObject({ type: 'png' });
  });

  it('count as used now when they are there, and mend a file holding other bytes', async () => {
    const { kept, folder } = stores();
    await mkdir(folder);
    await writeFile(path.join(folder, `${SHA256}.png`), PICTURE);
    await longAgo(path.join(folder, `${SHA256}.png`));
    await writeFile(path.join(folder, `${OTHER_SHA256}.png`), 'cut short');
    await kept.add([await brought(SHA256, PICTURE), await brought(OTHER_SHA256, OTHER)], nothing);
    expect(await kept.bytes(OTHER_SHA256)).toMatchObject({ type: 'png' });
    expect(await kept.prune(async () => [])).toBe(0);
  });

  it('are all taken in or none: those that were there stay', async () => {
    const { kept, folder } = stores();
    const lost = { sha256: 'f'.repeat(64), type: 'png' as const, file: path.join(root, 'none') };
    await expect(kept.add([await brought(SHA256, PICTURE), lost], nothing)).rejects.toThrow();
    expect(existsSync(folder)).toBe(false);
    await mkdir(folder);
    await writeFile(path.join(folder, `${SHA256}.png`), PICTURE);
    await expect(
      kept.add([await brought(SHA256, PICTURE), await brought(OTHER_SHA256, OTHER), lost], nothing),
    ).rejects.toThrow();
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('are taken back when what is done next fails, which runs with them in place', async () => {
    const { kept, folder } = stores();
    let during: string[] = [];
    await expect(
      kept.add([await brought(SHA256, PICTURE)], async () => {
        during = await readdir(folder);
        await fails();
      }),
    ).rejects.toThrow('the next step failed');
    expect(during).toEqual([`${SHA256}.png`]);
    expect(existsSync(folder)).toBe(false);
  });

  it('do what is done next also when there is no picture', async () => {
    const { kept } = stores();
    await expect(kept.add([], fails)).rejects.toThrow('the next step failed');
  });

  it('never remove a file that was there, even one that could not be used', async () => {
    const { kept, folder } = stores();
    await mkdir(folder);
    await writeFile(path.join(folder, `${SHA256}.png`), 'cut short');
    await expect(kept.add([await brought(SHA256, PICTURE)], fails)).rejects.toThrow();
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('are refused while the library takes no writes, and nothing is made', async () => {
    const { pictures, folder } = stores();
    const refuseWrites = () => Promise.reject(new Error('The library is being moved.'));
    const kept = new WebsitePictures({ folder: () => folder, pictures, refuseWrites });
    await expect(kept.add([await brought(SHA256, PICTURE)], nothing)).rejects.toThrow(
      'The library is being moved.',
    );
    expect(existsSync(folder)).toBe(false);
  });

  it('wait for what was asked before them, and are refused when a move began meanwhile', async () => {
    const { pictures, folder } = stores();
    let moving = false;
    const refuseWrites = async () => {
      if (moving) throw new Error('The library is being moved.');
    };
    const kept = new WebsitePictures({ folder: () => folder, pictures, refuseWrites });
    const step = heldCallback();
    const first = kept.add([await brought(SHA256, PICTURE)], step.callback);
    const next = vi.fn(nothing);
    const second = kept.add([await brought(OTHER_SHA256, OTHER)], next);
    const refused = expect(second).rejects.toThrow('The library is being moved.');
    await step.called;
    expect(await settlesWithin(kept.idle(), 200)).toBe(false);
    expect(next).not.toHaveBeenCalled();
    moving = true;
    step.answer();
    await first;
    await refused;
    expect(next).not.toHaveBeenCalled();
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('are in place before a cleaning that was asked for meanwhile', async () => {
    const { kept, folder } = stores();
    const step = heldCallback();
    const adding = kept.add([await brought(SHA256, PICTURE)], step.callback);
    const used = vi.fn(async () => [SHA256]);
    const pruning = kept.prune(used);
    await step.called;
    expect(await settlesWithin(pruning, 200)).toBe(false);
    expect(used).not.toHaveBeenCalled();
    step.answer();
    await adding;
    expect(await pruning).toBe(0);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('are refused while the library is not there, and no folder is made where it was', async () => {
    const { pictures } = stores();
    const kept = new WebsitePictures({
      folder: () => path.join(root, 'drive', 'library', 'website-pictures'),
      pictures,
    });
    await expect(kept.add([await brought(SHA256, PICTURE)], nothing)).rejects.toMatchObject({
      code: 'FOLDER_UNREACHABLE',
    });
    expect(existsSync(path.join(root, 'drive'))).toBe(false);
  });
});

describe('a picture to keep while the library is not there', () => {
  it('is not copied while the library takes no writes', async () => {
    const { pictures, folder } = stores();
    const refuseWrites = () => Promise.reject(new Error('The library is being moved.'));
    const kept = new WebsitePictures({ folder: () => folder, pictures, refuseWrites });
    await expect(kept.keep([ADDRESS])).rejects.toThrow('The library is being moved.');
    expect(existsSync(folder)).toBe(false);
  });

  it('goes into the library as it is when that picture is written', async () => {
    const { website, pictures, folder } = stores();
    const second = solidPng(4, 4, [40, 200, 40, 255]);
    const address = 'https://a.ppy.sh/14?1700000000.png';
    website.on(`GET ${address}`, { bytes: second, headers: {} });
    const moved = path.join(root, 'moved', 'website-pictures');
    await mkdir(path.dirname(moved));
    // Moved once the first picture is in.
    const kept = new WebsitePictures({
      folder: () => (existsSync(path.join(folder, `${SHA256}.png`)) ? moved : folder),
      pictures,
    });
    await kept.keep([ADDRESS, address]);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
    expect(await readdir(moved)).toEqual([
      `${createHash('sha256').update(second).digest('hex')}.png`,
    ]);
  });

  it('does not stop the copies asked for after one that failed', async () => {
    const { pictures, folder } = stores();
    let at = path.join(root, 'drive', 'library', 'website-pictures');
    const kept = new WebsitePictures({ folder: () => at, pictures });
    await expect(kept.keep([ADDRESS])).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
    at = folder;
    expect(await kept.keep([ADDRESS])).toEqual([SHA256]);
  });

  it('is refused as other writes are, and no folder is made where it was', async () => {
    const { pictures } = stores();
    const library = path.join(root, 'drive', 'library');
    const kept = new WebsitePictures({
      folder: () => path.join(library, 'website-pictures'),
      pictures,
    });
    await expect(kept.keep([ADDRESS])).rejects.toMatchObject({
      code: 'FOLDER_UNREACHABLE',
      message:
        'The library folder cannot be reached; the website data was not kept. Check that its drive is connected, then try again.',
    });
    expect(existsSync(path.join(root, 'drive'))).toBe(false);
  });
});

describe('the kept pictures when the app starts', () => {
  const meta: ProjectMeta = {
    name: 'T',
    plays: [{ kind: 'replay', hash: 'a'.repeat(32) }],
    title: 'T',
    subtitle: 'S',
    beatmapMd5: null,
    durationMs: 1000,
    mediaCount: 0,
    createdAt: 1,
  };
  const OF_PROJECT = '1'.repeat(64);
  const OF_QUEUE = '2'.repeat(64);
  const UNUSED = '3'.repeat(64);
  const RECENT = '4'.repeat(64);

  async function app(
    fetch: FakeWebsite['fetch'] = async () => {
      throw new Error('No network in tests.');
    },
  ) {
    const builtinSkins = path.join(root, 'builtin');
    await mkdir(builtinSkins, { recursive: true });
    const warnings: string[] = [];
    const services = await createAppServices({
      dataDir: path.join(root, 'library'),
      cacheDir: path.join(root, 'cache'),
      settingsDir: path.join(root, 'settings'),
      helperExecutable: null,
      builtinSkins,
      pathOverrides: false,
      appVersion: '0.0.0-test',
      ...mediaWorkers(),
      encryption: noKeychain,
      // A link of the library is taken as for this app alone.
      askLinks: async () => true,
      defaultVideoFolder: path.join(root, 'Videos'),
      fetch,
      emit: () => {},
      log: { info: () => {}, note: () => {}, warn: (m) => warnings.push(m), error: () => {} },
    });
    return { services, warnings };
  }

  async function leftBehind(): Promise<string> {
    const { websitePictures } = dataPaths(path.join(root, 'library'));
    await mkdir(websitePictures, { recursive: true });
    const old = (Date.now() - 61 * DAY) / 1000;
    for (const name of [OF_PROJECT, OF_QUEUE, UNUSED, RECENT]) {
      const file = path.join(websitePictures, `${name}.png`);
      await writeFile(file, 'x');
      if (name !== RECENT) await utimes(file, old, old);
    }
    const { services } = await app();
    const website = { avatars: [{ userId: 1, sha256: OF_PROJECT }] };
    await services.projects.save('a'.repeat(12), meta, { website }, true);
    await services.close();
    const queued = path.join(root, 'settings', 'export-queue.json.newer');
    await mkdir(path.dirname(queued), { recursive: true });
    await writeFile(queued, JSON.stringify({ online: { avatars: [{ sha256: OF_QUEUE }] } }));
    return websitePictures;
  }

  const names = async (folder: string) => (await readdir(folder)).map((name) => name[0]).sort();

  it('are deleted when nothing names them and they were unused for two months', async () => {
    const folder = await leftBehind();
    const { services } = await app();
    services.start({ libraryPerformance: false });
    await until(async () => (await readdir(folder)).length === 3);
    expect(await names(folder)).toEqual(['1', '2', '4']);
    await services.close();
  });

  it('are all left while the folder leads into osu!’s own', async () => {
    const folder = await leftBehind();
    // A library that leads elsewhere is compared with the osu! folders.
    const elsewhere = path.join(root, 'elsewhere');
    await rename(folder, elsewhere);
    await symlink(elsewhere, folder, 'junction');
    const { services } = await app();
    vi.spyOn(services.local.osuFolders, 'look').mockResolvedValueOnce({
      own: { folder, places: ['websitePictures'] },
      inside: false,
      outward: [],
    });
    await services.libraryLocation.osuFoldersChanged();
    services.start({ libraryPerformance: false });
    await services.local.idle();
    await quietFor(300);
    expect(await names(folder)).toEqual(['1', '2', '3', '4']);
    await services.close();
  });

  it('are served from the library the application uses, a moved one too', async () => {
    const library = path.join(root, 'library');
    const { services } = await app();
    await mkdir(dataPaths(library).websitePictures, { recursive: true });
    await writeFile(path.join(dataPaths(library).websitePictures, `${SHA256}.png`), PICTURE);
    const served = () => resolveOrdUrl(`ord://picture/${SHA256}`, services.roots);
    expect(await served()).toMatchObject({ ok: true });
    const moved = path.join(root, 'moved');
    await services.libraryLocation.move(moved);
    expect(await served()).toMatchObject({ ok: true });
    await services.close();
  });

  it('are waited for by a move while they are copied, and no other is copied then', async () => {
    const website = new FakeWebsite();
    const second = solidPng(4, 4, [40, 200, 40, 255]);
    const address = 'https://a.ppy.sh/14?1700000000.png';
    website.on(`GET ${ADDRESS}`, { bytes: PICTURE, headers: {} });
    website.on(`GET ${address}`, { bytes: second, headers: {} });
    const { services } = await app(website.fetch);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { keptBytes } = PictureStore.prototype;
    const reading = vi
      .spyOn(PictureStore.prototype, 'keptBytes')
      .mockImplementationOnce(async function (this: PictureStore, url: string) {
        await held;
        return keptBytes.call(this, url);
      });
    const keeping = services.websitePictures.keep([ADDRESS, address]);
    const refused = expect(keeping).rejects.toMatchObject({ code: 'LIBRARY_MOVING' });
    await until(() => reading.mock.calls.length === 1);

    const moved = path.join(root, 'moved');
    const moving = services.libraryLocation.move(moved);
    expect(await settlesWithin(moving, 300)).toBe(false);
    await expect(services.websitePictures.keep([ADDRESS])).rejects.toMatchObject({
      code: 'LIBRARY_MOVING',
      message: 'The library is being moved; try again afterwards.',
    });
    release();
    await refused;
    await moving;
    expect(await readdir(dataPaths(moved).websitePictures)).toEqual([`${SHA256}.png`]);
    reading.mockRestore();
    await services.close();
  });

  it('are all left while a project cannot be read', async () => {
    const folder = await leftBehind();
    const { projects } = dataPaths(path.join(root, 'library'));
    await writeFile(path.join(projects, `${'b'.repeat(12)}.json`), 'not a project');
    const { services, warnings } = await app();
    services.start({ libraryPerformance: false });
    await until(() => warnings.includes('The kept pictures could not be tidied.'));
    expect(await names(folder)).toEqual(['1', '2', '3', '4']);
    await services.close();
  });
});
