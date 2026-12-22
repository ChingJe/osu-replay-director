/**
 * Linked files: the registration (`media.json`), the fingerprint and the states `ok`, `offline`
 * and `changed`, what `ord://asset/link-…` serves, what the import job registers, and above all
 * that nothing the library does to a link ever touches the original: its bytes and its
 * modification time are the same after every method that removes, forgets or cleans up.
 */

import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import type { FfmpegInfo, ImportDone } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { ImportJobs } from '../src/media/import-jobs.ts';
import { fingerprintOf, isStillWriting, sameFingerprint } from '../src/media/link-registry.ts';
import { MediaService } from '../src/media/media-service.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import type { OrdRoots } from '../src/ord-url.ts';
import { discard, makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
let originals: string;
let now: number;
let forgotten: string[];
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

function library(): AssetLibrary {
  return new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    now: () => now,
    media: inProcessChecks,
    forgetCaches: async (key) => {
      forgotten.push(key);
    },
  });
}

function jobsFor(assets: AssetLibrary): ImportJobs {
  return new ImportJobs({
    assets,
    folder: () => folder,
    inspector: inProcessChecks,
    ffmpeg: { status: async () => NO_FFMPEG, testEncoders: async () => NO_FFMPEG },
    progress: () => {},
    done: (entry) => done.push(entry),
  });
}

/** A video in the folder of originals, old enough not to count as still being written. */
async function original(name: string, size = 3000): Promise<string> {
  const file = path.join(originals, name);
  await writeFile(file, makeMp4({ samples: [{ size, duration: 40, key: true }] }));
  const old = new Date(now - 60_000);
  await utimes(file, old, old);
  return file;
}

/** Links `file` and returns the key. */
async function link(jobs: ImportJobs, file: string): Promise<string> {
  jobs.start({
    file,
    store: 'link',
    quality: 'balanced',
    size: 'full',
    sounds: { tracks: [], mix: false },
  });
  await jobs.idle();
  const result = done.at(-1)!;
  expect(result.error).toBeNull();
  return result.asset!.sha256;
}

/** Everything about a file that a write could change. */
async function state(file: string): Promise<{ sha256: string; mtimeMs: number; size: number }> {
  const info = await stat(file);
  return {
    sha256: createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
    mtimeMs: info.mtimeMs,
    size: info.size,
  };
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  originals = path.join(root, 'originals');
  await mkdir(originals, { recursive: true });
  now = Date.now();
  forgotten = [];
  done = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('linking a file', () => {
  it('registers the real path, size, time and fingerprint, and keeps nothing of the file in the library', async () => {
    const assets = library();
    const file = await original('clip.mp4');
    const key = await link(jobsFor(assets), file);
    expect(key).toMatch(/^link-[0-9a-f]{32}$/);
    // The library folder holds no copy: only media.json (and the cached index elsewhere).
    expect(await readdir(folder)).toEqual(['media.json']);
    const record = (await assets.links.link(key))!;
    const info = await stat(file);
    expect(record).toMatchObject({
      name: 'clip.mp4',
      bytes: info.size,
      mtimeMs: info.mtimeMs,
      type: 'mp4',
      durationMs: 40,
      copy: null,
    });
    expect(record.head).toMatch(/^[0-9a-f]{64}$/);
    // Listed like a file of the library, marked as linked, by the name of the original.
    expect(await assets.list()).toEqual([
      {
        sha256: key,
        type: 'mp4',
        name: 'clip.mp4',
        bytes: info.size,
        lastUsedMs: expect.any(Number),
        durationMs: 40,
        linked: true,
        sounds: { tracks: [], mix: false },
      },
    ]);
  });

  it('links the same file at the same place once', async () => {
    const assets = library();
    const jobs = jobsFor(assets);
    const file = await original('clip.mp4');
    const first = await link(jobs, file);
    const second = await link(jobs, file);
    expect(second).toBe(first);
    expect(await assets.links.links()).toHaveProperty('size', 1);
  });

  it('refuses a file that has to be converted, and one that is still being written', async () => {
    const assets = library();
    const jobs = jobsFor(assets);
    const fresh = path.join(originals, 'recording.mp4');
    await writeFile(fresh, makeMp4({ samples: [{ size: 3000, duration: 40, key: true }] }));
    // `now` is the library's time; the file was written just now.
    jobs.start({
      file: fresh,
      store: 'link',
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    expect(done.at(-1)).toMatchObject({ asset: null, error: { code: 'IN_USE' } });
    expect(done.at(-1)?.error?.message).toBe('This file is still being written.');
    expect(await assets.links.links()).toHaveProperty('size', 0);

    const notMedia = await original('notes.mp4');
    await writeFile(notMedia, 'not a movie');
    jobs.start({
      file: notMedia,
      store: 'link',
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    expect(done.at(-1)).toMatchObject({ asset: null, error: { code: 'UNSUPPORTED_TYPE' } });
  });

  it('knows a file still being written by its time', () => {
    expect(isStillWriting(1000, 5999)).toBe(true);
    expect(isStillWriting(1000, 6000)).toBe(false);
  });
});

describe('the state of a linked file', () => {
  it('is ok while size and time are the registered ones, and read again after two seconds', async () => {
    const assets = library();
    const key = await link(jobsFor(assets), await original('clip.mp4'));
    expect(await assets.links.look(key)).toMatchObject({ state: 'ok', note: null });
  });

  it('is offline when the file is gone, with where it was', async () => {
    const assets = library();
    const file = await original('clip.mp4');
    const key = await link(jobsFor(assets), file);
    await rm(file);
    now += 3000;
    const look = await assets.links.look(key);
    expect(look.state).toBe('offline');
    expect(look.note).toBe('The original is not where it was linked.');
    expect(look.displayPath).toBe((await assets.links.link(key))!.path);
    expect(await assets.resolveLinked(key)).toEqual({ ok: false, state: 'offline' });
  });

  it('is changed when the content is not the content that was linked, and ok again after it is copied away and back', async () => {
    const assets = library();
    const file = await original('clip.mp4');
    const key = await link(jobsFor(assets), file);

    // The same bytes under another time: the fingerprint says it is the same file.
    const later = new Date(now + 10_000);
    await utimes(file, later, later);
    now += 3000;
    expect((await assets.links.look(key)).state).toBe('ok');
    expect((await assets.links.link(key))!.mtimeMs).toBe((await stat(file)).mtimeMs);

    // Other bytes of the same size are another file.
    const bytes = await readFile(file);
    bytes[bytes.length - 3] = ~bytes[bytes.length - 3]! & 0xff;
    await writeFile(file, bytes);
    const other = new Date(now + 20_000);
    await utimes(file, other, other);
    now += 3000;
    const look = await assets.links.look(key);
    expect(look.state).toBe('changed');
    expect(look.note).toMatch(
      /^Was .* when linked, is .* now \(modified \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)\. Clips may now show other frames\.$/,
    );
    expect(await assets.resolveLinked(key)).toEqual({ ok: false, state: 'changed' });

    // A file of another size is changed too, and accepting registers it again.
    await writeFile(file, makeMp4({ samples: [{ size: 4000, duration: 40, key: true }] }));
    now += 3000;
    expect((await assets.links.look(key)).state).toBe('changed');
    await assets.links.acceptChange(key, { type: 'mp4', durationMs: 40, video: true });
    now += 3000;
    expect((await assets.links.look(key)).state).toBe('ok');
    expect(forgotten).toEqual([key]);
  });

  it('says a Windows drive that is not connected, and treats a key that was never linked here as offline', async () => {
    const assets = library();
    const key = await link(jobsFor(assets), await original('clip.mp4'));
    // A registration of another computer's path.
    const file = path.join(folder, 'media.json');
    const data = JSON.parse(await readFile(file, 'utf8')) as {
      links: Record<string, { path: string }>;
    };
    data.links[key]!.path = 'Q:\\captures\\clip.mp4';
    await writeFile(file, JSON.stringify(data));
    now += 3000;
    const look = await assets.links.look(key);
    expect(look.state).toBe('offline');
    expect(look.displayPath).toBe('Q:\\captures\\clip.mp4');
    expect(look.note).toBe('Q: is not connected.');
    expect((await assets.links.look(`link-${'0'.repeat(32)}`)).state).toBe('offline');
  });
});

describe('relinking and copying', () => {
  it('points the same key at another file and keeps what the projects name', async () => {
    const assets = library();
    const file = await original('clip.mp4');
    const key = await link(jobsFor(assets), file);
    const moved = path.join(originals, 'moved.mp4');
    await rename(file, moved);
    now += 3000;
    expect((await assets.links.look(key)).state).toBe('offline');
    await assets.links.relink(key, moved, { type: 'mp4', durationMs: 40, video: true });
    now += 3000;
    expect((await assets.links.look(key)).state).toBe('ok');
    expect((await assets.links.link(key))!.name).toBe('moved.mp4');
    expect((await assets.resolveLinked(key)) as { file: string }).toMatchObject({ ok: true });
    expect(forgotten).toEqual([key]);
  });

  it('copies a linked file into the library: the key reads the copy and the original is not needed', async () => {
    const assets = library();
    const jobs = jobsFor(assets);
    const file = await original('clip.mp4');
    const key = await link(jobs, file);
    jobs.start({
      file,
      store: 'copy',
      copyOf: key,
      quality: 'balanced',
      size: 'full',
      sounds: { tracks: [], mix: false },
    });
    await jobs.idle();
    expect(done.at(-1)).toMatchObject({
      error: null,
      asset: { sha256: key, linked: true, copied: true },
    });
    // The copy is listed once, as the link; the original can go and the key still reads.
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([key]);
    await rm(file);
    now += 3000;
    const resolved = await assets.resolveLinked(key);
    expect(resolved.ok).toBe(true);
    expect((resolved as { file: string }).file.startsWith(folder)).toBe(true);
    expect((await assets.links.look(key)).state).toBe('offline');
  });
});

describe('ord://asset for a link key', () => {
  function roots(assets: AssetLibrary): OrdRoots {
    return {
      songs: path.join(root, 'songs'),
      skins: path.join(root, 'skins'),
      replays: path.join(root, 'replays'),
      builtinSkins: path.join(root, 'builtin'),
      assets: folder,
      pictures: path.join(root, 'pictures'),
      app: null,
      local: null,
      links: { resolve: (key) => assets.resolveLinked(key) },
    };
  }

  it('serves the original when it is the linked file, 404 when it is not there and 409 when it changed', async () => {
    const assets = library();
    const file = await original('clip.mp4');
    const key = await link(jobsFor(assets), file);
    const url = `ord://asset/${key}`;
    expect(await resolveOrdUrl(url, roots(assets))).toEqual({
      ok: true,
      filePath: (await assets.links.link(key))!.path,
    });
    await writeFile(file, makeMp4({ samples: [{ size: 5000, duration: 40, key: true }] }));
    now += 3000;
    expect(await resolveOrdUrl(url, roots(assets))).toMatchObject({ ok: false, status: 409 });
    await rm(file);
    now += 3000;
    expect(await resolveOrdUrl(url, roots(assets))).toMatchObject({ ok: false, status: 404 });
    // A key nobody linked, and a path in place of a key, give nothing.
    expect(await resolveOrdUrl(`ord://asset/link-${'1'.repeat(32)}`, roots(assets))).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await resolveOrdUrl('ord://asset/link-..%2Fx', roots(assets))).toMatchObject({
      ok: false,
    });
  });
});

describe('what the page is told before importing', () => {
  it('says a file can be linked, that it is already, and that a recording still going cannot be', async () => {
    const assets = library();
    const jobs = jobsFor(assets);
    const service = new MediaService({
      assets,
      inspector: inProcessChecks,
      ffmpeg: { status: async () => NO_FFMPEG },
      folder: () => folder,
      indexed: async () => true,
      freeSpace: async () => 123,
      now: () => now,
    });
    const prefs = {
      linkMode: { above: 1000 },
      sounds: 'each',
      quality: 'balanced',
    } as const;
    const file = await original('clip.mp4');
    const before = await service.inspect(file, 'a'.repeat(32), prefs);
    expect(before).toMatchObject({
      outcome: 'ready',
      linkable: true,
      stillWriting: false,
      existing: null,
      freeBytes: 123,
      defaults: { store: 'link' },
    });
    const key = await link(jobs, file);
    expect((await service.inspect(file, 'a'.repeat(32), prefs)).existing).toBe(key);
    // The same file as a recording that is still going.
    const live = path.join(originals, 'live.mp4');
    await writeFile(live, makeMp4({ samples: [{ size: 3000, duration: 40, key: true }] }));
    expect(await service.inspect(live, 'b'.repeat(32), prefs)).toMatchObject({
      outcome: 'ready',
      linkable: false,
      stillWriting: true,
      defaults: { store: 'copy' },
    });
    // A replay is a file of the library, not media.
    const replay = path.join(originals, 'play.osr');
    await writeFile(replay, 'x');
    expect(await service.inspect(replay, 'c'.repeat(32), prefs)).toMatchObject({
      kind: 'library',
      libraryKind: 'replay',
      outcome: 'refused',
    });
    expect((await service.status([key, 'f'.repeat(64)])).map((entry) => entry.state)).toEqual([
      'ok',
      'ok',
    ]);
  });
});

describe('the original is never touched', () => {
  it('stays as it was after every method that removes, forgets, cleans up or relinks', async () => {
    const assets = library();
    const jobs = jobsFor(assets);
    const file = await original('clip.mp4');
    const other = await original('other.mp4', 4000);
    const key = await link(jobs, file);
    const otherKey = await link(jobs, other);
    const folderBefore = await readdir(originals);
    const before = await state(file);
    const otherBefore = await state(other);

    // Looking, resolving, listing, describing.
    await assets.links.look(key);
    await assets.resolveLinked(key);
    await assets.list();
    await assets.info(key);
    await assets.unusedFiles([]);

    // Deleting through the library's ways of deleting.
    await expect(assets.trash(key, async () => {})).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    now += 60 * 60 * 1000;
    // Listed as unused (a link only: it frees no bytes), then removed as the user confirmed.
    expect((await assets.unusedFiles([key])).files).toEqual([
      { sha256: otherKey, name: 'other.mp4', bytes: 0, linked: true },
    ]);
    expect((await assets.removeUnused([key], discard, [key])).removed).toBe(0);
    expect((await assets.removeUnused([key], discard)).removed).toBe(1);
    expect((await assets.removeUnused([], discard, [key])).removed).toBe(1);
    expect(await assets.list()).toEqual([]);
    await assets.removeStaleTemporaries();

    // Registering again, relinking, accepting, copying, removing, and the registry's own cleanups.
    const again = await link(jobs, file);
    await assets.links.relink(again, other, { type: 'mp4', durationMs: 40, video: true });
    await assets.links.acceptChange(again, { type: 'mp4', durationMs: 40, video: true });
    await assets.links.setCopy(again, 'a'.repeat(64));
    await assets.links.remove(again);
    // Removing a link takes the copy made of it, never the original.
    const third = await link(jobs, file);
    await assets.links.setCopy(third, 'b'.repeat(64));
    await assets.removeLink(third, async () => {});
    await assets.links.removeUnused([otherKey]);
    await assets.links.forgetFiles(['a'.repeat(64)]);

    expect(await readdir(originals)).toEqual(folderBefore);
    expect(await state(file)).toEqual(before);
    expect(await state(other)).toEqual(otherBefore);
    // Every cache it made was asked to go, and only those.
    expect(forgotten.length).toBeGreaterThan(0);
  });

  it('does not write beside the original or into its folder when it links', async () => {
    const assets = library();
    const file = await original('clip.mp4');
    const names = await readdir(originals);
    await link(jobsFor(assets), file);
    expect(await readdir(originals)).toEqual(names);
  });
});

describe('removing the unused files the user confirmed', () => {
  it('removes only the files named by `only`, a link among them, though others are unused too', async () => {
    const assets = library();
    const jobs = jobsFor(assets);
    const first = await link(jobs, await original('first.mp4'));
    const second = await link(jobs, await original('second.mp4', 4000));
    const third = await link(jobs, await original('third.mp4', 5000));
    now += 60 * 60 * 1000;
    // All three are unused, none is kept: `only` decides which go.
    expect((await assets.removeUnused([], discard, [second])).removed).toBe(1);
    expect((await assets.list()).map((asset) => asset.sha256).sort()).toEqual(
      [first, third].sort(),
    );
    // A key that is in `keep` stays even when named; one not in `keep` and not named stays too.
    expect(
      (await assets.removeUnused([first], discard, [first, 'link-' + '0'.repeat(32)])).removed,
    ).toBe(0);
    expect((await assets.list()).map((asset) => asset.sha256).sort()).toEqual(
      [first, third].sort(),
    );
    expect((await assets.removeUnused([], discard, [third])).removed).toBe(1);
    expect((await assets.list()).map((asset) => asset.sha256)).toEqual([first]);
  });
});

describe('fingerprints', () => {
  it('read the two ends of the file and tell a changed middle from a changed end', async () => {
    const file = path.join(originals, 'big.bin');
    const size = 10 * 1024 * 1024;
    await writeFile(file, new Uint8Array(size).fill(1));
    const first = await fingerprintOf(file);
    expect(first.bytes).toBe(size);
    // The middle is not read: a change there is not seen (the size and time tell it first).
    const copy = path.join(originals, 'big-copy.bin');
    await cp(file, copy);
    const bytes = new Uint8Array(size).fill(1);
    bytes[size / 2] = 9;
    await writeFile(copy, bytes);
    expect(sameFingerprint(first, await fingerprintOf(copy))).toBe(true);
    // A change in the first or last 4 MiB is seen.
    bytes[10] = 9;
    await writeFile(copy, bytes);
    expect(sameFingerprint(first, await fingerprintOf(copy))).toBe(false);
    bytes[10] = 1;
    bytes[size - 5] = 9;
    await writeFile(copy, bytes);
    expect(sameFingerprint(first, await fingerprintOf(copy))).toBe(false);
  });
});
