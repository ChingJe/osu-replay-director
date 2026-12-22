/**
 * Finding a linked file that moved, relinking it, accepting a changed file, copying a linked
 * file into the library and removing a link: the places searched (a fake computer), and the whole
 * thing against real files in a temporary folder.
 */

import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import type { FfmpegInfo, ImportDone } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aacConfig, makeMp4 } from '../../../test-support/videos.ts';
import { OrdError } from '../src/errors.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { ImportJobs } from '../src/media/import-jobs.ts';
import { MediaService } from '../src/media/media-service.ts';
import { candidatePaths } from '../src/media/relink-candidates.ts';
import type { CandidateHost } from '../src/media/relink-candidates.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';

/** A computer with the files in `files` and the folders of `tree` (folder to the folders in it). */
function computer(
  platform: NodeJS.Platform,
  files: readonly string[],
  tree: Record<string, string[]> = {},
): CandidateHost {
  return {
    platform,
    exists: async (file) => files.includes(file),
    folders: async (folder) => tree[folder] ?? [],
  };
}

describe('where a moved linked file may be', () => {
  it('tries the same path on the other drive letters of Windows, and the same name in a relinked folder', async () => {
    const host = computer('win32', [
      'D:\\Captures\\2026\\a.mkv',
      'F:\\Captures\\2026\\a.mkv',
      'G:\\Elsewhere\\a.mkv',
      'C:\\Captures\\2026\\a.mkv',
    ]);
    expect(await candidatePaths('E:\\Captures\\2026\\a.mkv', ['G:\\Elsewhere'], host)).toEqual([
      'C:\\Captures\\2026\\a.mkv',
      'D:\\Captures\\2026\\a.mkv',
      'F:\\Captures\\2026\\a.mkv',
      'G:\\Elsewhere\\a.mkv',
    ]);
    // Never the original itself.
    expect(await candidatePaths('D:\\Captures\\2026\\a.mkv', [], host)).not.toContain(
      'D:\\Captures\\2026\\a.mkv',
    );
  });

  it('tries the same path below the other mount points', async () => {
    const host = computer(
      'linux',
      [
        '/media/me/DISK2/rec/a.mkv',
        '/media/DISK3/rec/a.mkv',
        '/mnt/old/rec/a.mkv',
        '/Volumes/Big/rec/a.mkv',
      ],
      {
        '/media': ['me', 'DISK3'],
        '/media/me': ['DISK1', 'DISK2'],
        '/media/DISK3': ['rec'],
        '/mnt': ['old'],
        '/Volumes': ['Big'],
      },
    );
    expect(await candidatePaths('/media/me/DISK1/rec/a.mkv', [], host)).toEqual([
      '/media/me/DISK2/rec/a.mkv',
    ]);
    expect(await candidatePaths('/Volumes/Small/rec/a.mkv', [], host)).toEqual([
      '/Volumes/Big/rec/a.mkv',
    ]);
    // A path on no mount point has no others.
    expect(await candidatePaths('/home/me/rec/a.mkv', [], host)).toEqual([]);
  });
});

let root: string;
let folder: string;
let originals: string;
let now: number;
let done: ImportDone[];

const NO_FFMPEG: FfmpegInfo = {
  found: false,
  path: null,
  userChosen: false,
  version: null,
  encoders: [],
  aac: false,
  media: NO_FFMPEG_MEDIA,
};

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  originals = path.join(root, 'originals');
  await mkdir(originals, { recursive: true });
  now = Date.now();
  done = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** The system's trash, stood in for by removing the file. */
const trash = (file: string): Promise<void> => rm(file);

async function original(name: string, size = 3000): Promise<string> {
  const file = path.join(originals, name);
  await writeFile(file, makeMp4({ samples: [{ size, duration: 40, key: true }] }));
  const old = new Date(now - 60_000);
  await utimes(file, old, old);
  return file;
}

/** The original is gone (as when the drive is not there): the link shows offline. */
async function lose(file: string): Promise<void> {
  await rm(file);
  now += 3000;
}

function setup() {
  const forgotten: string[] = [];
  const assets = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    now: () => now,
    media: inProcessChecks,
    forgetCaches: async (key) => {
      forgotten.push(key);
    },
  });
  const jobs = new ImportJobs({
    assets,
    folder: () => folder,
    inspector: inProcessChecks,
    ffmpeg: { status: async () => NO_FFMPEG, testEncoders: async () => NO_FFMPEG },
    progress: () => {},
    done: (entry) => done.push(entry),
  });
  const service = new MediaService({
    assets,
    inspector: inProcessChecks,
    ffmpeg: { status: async () => NO_FFMPEG },
    folder: () => folder,
    indexed: async () => true,
    now: () => now,
  });
  const link = async (file: string): Promise<string> => {
    jobs.start({
      file,
      store: 'link',
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    return done.at(-1)!.asset!.sha256;
  };
  return { assets, jobs, service, link, forgotten };
}

describe('relinking', () => {
  it('finds the file again in a relinked folder, says whether it is the same file, and relinks with the key kept', async () => {
    const { assets, service, link } = setup();
    const a = await link(await original('a.mp4'));
    const b = await link(await original('b.mp4', 4000));
    // Both move to another folder.
    const moved = path.join(root, 'moved');
    await mkdir(moved);
    await rename(path.join(originals, 'a.mp4'), path.join(moved, 'a.mp4'));
    await rename(path.join(originals, 'b.mp4'), path.join(moved, 'b.mp4'));
    now += 3000;
    expect((await service.status([a, b])).map((entry) => entry.state)).toEqual([
      'offline',
      'offline',
    ]);
    expect(await service.relinkCandidates(a)).toEqual([]);

    // The user relinks the first by choosing it; the other is then found beside it.
    const chosen = await service.compareChosen(a, path.join(moved, 'a.mp4'));
    expect(chosen).toMatchObject({ same: true, note: 'This is the same file.' });
    const status = await service.relink(a, path.join(moved, 'a.mp4'));
    expect(status).toMatchObject({ key: a, state: 'ok', note: null, indexed: true });
    const found = await service.relinkCandidates(b);
    expect(found.map((entry) => entry.file)).toEqual(
      [await realpathOf(path.join(moved, 'b.mp4'))].map(() => path.join(moved, 'b.mp4')),
    );
    expect(found[0]!.candidate).toMatchObject({ same: true });
    expect((await service.relink(b, found[0]!.file)).state).toBe('ok');
    // The keys are the ones the projects name.
    expect((await assets.list()).map((asset) => asset.sha256).sort()).toEqual([a, b].sort());
  });

  it('says a file that only looks like the linked one, and relinks to it when the user insists', async () => {
    const { service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await lose(file);
    const other = await original('other.mp4', 5000);
    const candidate = await service.compareChosen(key, other);
    expect(candidate).toMatchObject({ same: false, note: 'This looks like another file.' });
    expect((await service.relink(key, other)).state).toBe('ok');
  });

  it('refuses a file that is not a video the application reads as it is, or is another kind', async () => {
    const { service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await lose(file);
    const notMedia = path.join(originals, 'x.mp4');
    await writeFile(notMedia, 'nothing');
    await expect(service.relink(key, notMedia)).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
    await expect(service.relink(`link-${'1'.repeat(32)}`, notMedia)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('accepting a changed file', () => {
  it('registers the changed file again and keeps the key, and asks for what was made from the old content to go', async () => {
    const { service, link, forgotten } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await writeFile(file, makeMp4({ samples: [{ size: 6000, duration: 80, key: true }] }));
    await utimes(file, new Date(now - 60_000), new Date(now - 60_000));
    now += 3000;
    expect((await service.status([key]))[0]!.state).toBe('changed');
    const after = await service.acceptChange(key);
    expect(after).toMatchObject({ state: 'ok', note: null });
    expect(forgotten).toEqual([key]);
  });

  it('refuses a changed file that now has to be converted', async () => {
    const { service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await writeFile(file, 'it is not a video any more');
    await utimes(file, new Date(now - 60_000), new Date(now - 60_000));
    now += 3000;
    await expect(service.acceptChange(key)).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
  });
});

describe('copying and removing', () => {
  it('copies only a linked file that is there as linked, and only once', async () => {
    const { service, link, jobs } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    expect(await service.copyableOriginal(key)).toBe(await realpathOf(file));
    jobs.start({
      file: await service.copyableOriginal(key),
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    await expect(service.copyableOriginal(key)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // And not one that changed or is gone.
    const other = await original('b.mp4', 4000);
    const gone = await link(other);
    await rm(other);
    now += 3000;
    await expect(service.copyableOriginal(gone)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('removes a link, not the file, and says where files are for the file manager', async () => {
    const { assets, service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    const before = await readFile(file);
    expect(await service.locate(key)).toBe(await realpathOf(file));
    await service.removeLink(key, trash);
    expect(await assets.list()).toEqual([]);
    expect(await readFile(file)).toEqual(before);
    await expect(service.removeLink(key, trash)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await stat(file)).isFile()).toBe(true);
    // A file the library holds is found in the library folder.
    const held = path.join(originals, 'held.mp4');
    await writeFile(held, makeMp4({ samples: [{ size: 3500, duration: 40, key: true }] }));
    const info = await assets.addFile(held, ['mp4']);
    expect((await service.locate(info.sha256)).startsWith(folder)).toBe(true);
  });
});

async function realpathOf(file: string): Promise<string> {
  const { realpath } = await import('node:fs/promises');
  return realpath(file);
}

describe('what a relink or an accepted change must be', () => {
  it('refuses a file on a network share', async () => {
    const { service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await lose(file);
    await expect(service.relink(key, '\\\\host\\share\\a.mp4')).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(service.relink(key, '//host/share/a.mp4')).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('refuses to relink a link that is as it was linked, and a file still being written', async () => {
    const { service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    const other = await original('other.mp4', 5000);
    await expect(service.relink(key, other)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await lose(file);
    // Written just now.
    await writeFile(other, makeMp4({ samples: [{ size: 5100, duration: 40, key: true }] }));
    await expect(service.relink(key, other)).rejects.toMatchObject({ code: 'IN_USE' });
    await utimes(other, new Date(now - 60_000), new Date(now - 60_000));
    expect((await service.relink(key, other)).state).toBe('ok');
  });

  it('refuses a sound for a video, and leaves the link as it was', async () => {
    const { assets, service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await lose(file);
    const before = JSON.stringify(await assets.links.link(key));
    const sound = path.join(originals, 'song.m4a');
    await writeFile(
      sound,
      makeMp4({
        samples: [{ size: 20, duration: 40, key: true }],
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
      }),
    );
    const aged = new Date(now - 60_000);
    await utimes(sound, aged, aged);
    await expect(service.relink(key, sound)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(JSON.stringify(await assets.links.link(key))).toBe(before);
  });

  it('leaves the link as it was when the new file cannot be indexed', async () => {
    const forgotten: string[] = [];
    const failing = { on: false };
    const assets = new AssetLibrary({
      folder: () => folder,
      inUse: async () => [],
      now: () => now,
      media: {
        inspect: (file) => inProcessChecks.inspect(file),
        index: async (file, key, keep) => {
          if (failing.on) throw new OrdError('UNSUPPORTED_TYPE', 'The video is cut short.');
          return inProcessChecks.index(file, key, keep);
        },
      },
      forgetCaches: async (key) => {
        forgotten.push(key);
      },
    });
    const jobs = new ImportJobs({
      assets,
      folder: () => folder,
      inspector: inProcessChecks,
      ffmpeg: { status: async () => NO_FFMPEG, testEncoders: async () => NO_FFMPEG },
      progress: () => {},
      done: (entry) => done.push(entry),
    });
    const service = new MediaService({
      assets,
      inspector: inProcessChecks,
      ffmpeg: { status: async () => NO_FFMPEG },
      folder: () => folder,
      indexed: async () => true,
      now: () => now,
    });
    const file = await original('a.mp4');
    jobs.start({
      file,
      store: 'link',
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    const key = done.at(-1)!.asset!.sha256;
    const other = await original('b.mp4', 4000);
    await lose(file);
    const before = JSON.stringify(await assets.links.link(key));
    failing.on = true;
    await expect(service.relink(key, other)).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
    expect(JSON.stringify(await assets.links.link(key))).toBe(before);
    expect(forgotten).toEqual([]);
    // A changed file that fails the same way is not accepted either.
    await writeFile(file, makeMp4({ samples: [{ size: 5000, duration: 40, key: true }] }));
    const aged = new Date(now - 60_000);
    await utimes(file, aged, aged);
    now += 3000;
    await expect(service.acceptChange(key)).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
    expect(JSON.stringify(await assets.links.link(key))).toBe(before);
  });

  it('does not take a file that is still being written as the changed file', async () => {
    const { service, link } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    await writeFile(file, makeMp4({ samples: [{ size: 5000, duration: 40, key: true }] }));
    // Written just now.
    await expect(service.acceptChange(key)).rejects.toMatchObject({ code: 'IN_USE' });
  });
});

describe('a copy of a linked file', () => {
  it('that the library held already stays listed as itself, and is kept when the link is removed', async () => {
    const { assets, jobs, link, service } = setup();
    const file = await original('a.mp4');
    const held = await assets.addFile(file, ['mp4']);
    const key = await link(file);
    jobs.start({
      file,
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    const listed = (await assets.list()).map((asset) => asset.sha256).sort();
    expect(listed).toEqual([held.sha256, key].sort());
    expect((await assets.resolveLinked(key)).ok).toBe(true);
    await service.removeLink(key, trash);
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([held.sha256]);
  });

  it('that the link made itself goes with the link', async () => {
    const { assets, jobs, link, service } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    jobs.start({
      file,
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    expect((await readdir(folder)).filter((name) => name.endsWith('.mp4'))).toHaveLength(1);
    // Not removed as unused while the link stands.
    now += 60 * 60 * 1000;
    expect((await assets.removeUnused([key], discard)).removed).toBe(0);
    const trashed: string[] = [];
    await service.removeLink(key, async (item) => {
      trashed.push(item);
      await rm(item);
    });
    // The copy went through the trash (not removed for good); the original was not touched.
    expect(trashed).toHaveLength(1);
    expect(path.dirname(trashed[0]!)).toBe(folder);
    expect((await readdir(folder)).filter((name) => name.endsWith('.mp4'))).toHaveLength(0);
    expect(await assets.list()).toEqual([]);
    expect((await stat(file)).isFile()).toBe(true);
  });

  it('that cannot be moved to the trash keeps the link and the copy', async () => {
    const { assets, jobs, link, service } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    jobs.start({
      file,
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    const busy = Object.assign(new Error('busy'), { code: 'EBUSY' });
    await expect(
      service.removeLink(key, async () => {
        throw busy;
      }),
    ).rejects.toMatchObject({ code: 'IN_USE' });
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([key]);
    expect((await readdir(folder)).filter((name) => name.endsWith('.mp4'))).toHaveLength(1);
  });

  it('whose link record cannot be removed still has its other records dropped once the copy is trashed', async () => {
    const { assets, jobs, link, service } = setup();
    const file = await original('a.mp4');
    const key = await link(file);
    jobs.start({
      file,
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    const forget = vi.spyOn(assets.links, 'forgetFiles');
    vi.spyOn(assets.links, 'remove').mockRejectedValueOnce(new Error('disk failure'));
    await expect(service.removeLink(key, trash)).rejects.toThrow('disk failure');
    expect(forget).toHaveBeenCalledTimes(1);
    expect((await readdir(folder)).filter((name) => name.endsWith('.mp4'))).toHaveLength(0);
  });
});

describe('removing a link that holds a copy', () => {
  /** A linked file with a copy the link made of itself, and that copy's hash. */
  async function copied() {
    const setupResult = setup();
    const file = await original('a.mp4');
    const key = await setupResult.link(file);
    setupResult.jobs.start({
      file,
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await setupResult.jobs.idle();
    const copy = (await setupResult.assets.links.link(key))!.copy!;
    return { ...setupResult, key, copy };
  }
  const names = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(path.join(folder, 'names.json'), 'utf8')) as Record<string, unknown>;

  it('deletes the name of the copy', async () => {
    const { service, key, copy } = await copied();
    expect(Object.keys(await names())).toContain(copy);
    await service.removeLink(key, trash);
    expect(Object.keys(await names())).not.toContain(copy);
  });

  it('still forgets the link and the copy’s records when the name cannot be deleted', async () => {
    const { assets, service, key } = await copied();
    // The file of names cannot be written: a folder stands in its place.
    await rm(path.join(folder, 'names.json'));
    await mkdir(path.join(folder, 'names.json'));
    const forget = vi.spyOn(assets.links, 'forgetFiles');
    await expect(service.removeLink(key, trash)).rejects.toThrow();
    expect(forget).toHaveBeenCalledTimes(1);
    expect(await assets.links.link(key)).toBeNull();
    expect((await readdir(folder)).filter((name) => name.endsWith('.mp4'))).toHaveLength(0);
  });
});

describe('a drive mapped to a letter', () => {
  it('is linked as any path, stored as the system spells it, and then read, shown offline and relinked from there', async () => {
    // The system spells the picked path as another one, as Windows does for a mapped drive (a
    // share's path); a stand-in folder takes its place here.
    const share = path.join(root, 'share');
    await mkdir(share);
    const spelled = (file: string): string =>
      file.startsWith(originals) ? path.join(share, path.basename(file)) : file;
    const assets = new AssetLibrary({
      folder: () => folder,
      inUse: async () => [],
      now: () => now,
      media: inProcessChecks,
      realpath: async (file) => spelled(file),
    });
    const jobs = new ImportJobs({
      assets,
      folder: () => folder,
      inspector: inProcessChecks,
      ffmpeg: { status: async () => NO_FFMPEG, testEncoders: async () => NO_FFMPEG },
      progress: () => {},
      done: (entry) => done.push(entry),
    });
    const service = new MediaService({
      assets,
      inspector: inProcessChecks,
      ffmpeg: { status: async () => NO_FFMPEG },
      folder: () => folder,
      indexed: async () => true,
      now: () => now,
    });
    // The picked path is a drive's; what is on the disk is at the share's.
    const picked = path.join(originals, 'z.mp4');
    const stored = spelled(picked);
    await writeFile(stored, makeMp4({ samples: [{ size: 3000, duration: 40, key: true }] }));
    await utimes(stored, new Date(now - 60_000), new Date(now - 60_000));
    await writeFile(picked, await readFile(stored));
    await utimes(picked, new Date(now - 60_000), new Date(now - 60_000));
    jobs.start({
      file: picked,
      store: 'link',
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    const key = done.at(-1)!.asset!.sha256;
    expect(done.at(-1)!.error).toBeNull();
    expect((await assets.links.link(key))!.path).toBe(stored);
    // It reads from the stored path, and shows offline when that is gone.
    expect((await assets.resolveLinked(key)).ok).toBe(true);
    const bytes = await readFile(stored);
    await rm(stored);
    now += 3000;
    expect((await service.status([key]))[0]).toMatchObject({ state: 'offline' });
    // It is found again below the other place and relinked, with the key kept.
    const moved = path.join(root, 'share2');
    await mkdir(moved);
    const back = path.join(moved, 'z.mp4');
    await writeFile(back, bytes);
    await utimes(back, new Date(now - 60_000), new Date(now - 60_000));
    expect((await service.relink(key, back)).state).toBe('ok');
    expect((await assets.links.link(key))!.path).toBe(spelled(back));
  });
});
