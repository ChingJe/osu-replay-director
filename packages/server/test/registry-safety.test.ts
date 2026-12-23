/**
 * The record of linked files must never be lost to a failed read: a file that cannot be read
 * stops the change instead of being written over as if it were empty. A file that is not JSON, or
 * is of version 0, is read as empty and set aside by the next change. Entries this version
 * does not understand are kept.
 */

import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { isNetworkPath } from '../src/fs/local-path.ts';
import { isStillWriting } from '../src/media/link-registry.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
let now: number;

const SHA = 'a'.repeat(64);

const DETAILS = {
  type: 'mp4',
  durationMs: 40,
  sounds: { tracks: [], mix: false },
  video: true,
} as const;

function library(): AssetLibrary {
  return new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    now: () => now,
    media: inProcessChecks,
  });
}

async function original(name: string): Promise<string> {
  const file = path.join(root, name);
  await writeFile(
    file,
    makeMp4({ samples: [{ size: 3000 + name.length, duration: 40, key: true }] }),
  );
  const old = new Date(now - 60_000);
  const { utimes } = await import('node:fs/promises');
  await utimes(file, old, old);
  return file;
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  await mkdir(folder, { recursive: true });
  now = Date.now();
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('a registry that cannot be read', () => {
  it('is not written over: a read that fails (a file held by another program) stops the change and loses nothing', async () => {
    const assets = library();
    const a = await assets.links.add(await original('a.mp4'), DETAILS);
    const b = await assets.links.add(await original('bb.mp4'), DETAILS);
    const file = path.join(folder, 'media.json');
    const text = await readFile(file, 'utf8');
    // A failure that is not "the file is not there": here, a folder in its place (EISDIR).
    await rename(file, `${file}.held`);
    await mkdir(file);
    const fresh = library();
    await expect(fresh.links.remove(a.key)).rejects.toMatchObject({ code: 'INTERNAL' });
    await expect(fresh.links.links()).rejects.toMatchObject({ code: 'INTERNAL' });
    await expect(fresh.links.add(await original('c.mp4'), DETAILS)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    // Nothing was written over it: the file comes back and holds both.
    await rm(file, { recursive: true });
    await rename(`${file}.held`, file);
    expect(await readFile(file, 'utf8')).toBe(text);
    expect([...(await library().links.links()).keys()].sort()).toEqual([a.key, b.key].sort());
  });

  it('reads a file of version 0 as empty, and the first change sets it aside', async () => {
    const file = path.join(folder, 'media.json');
    const other = JSON.stringify({
      format: 'osu-replay-director/media',
      version: 0,
      files: {
        [SHA]: { origin: 'a.mov', converted: null, sounds: { mode: 'each' }, source: null },
      },
      links: {},
    });
    await writeFile(file, other);
    const assets = library();
    expect((await assets.links.links()).size).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(other);
    const added = await assets.links.add(await original('a.mp4'), DETAILS);
    const aside = (await readdir(folder)).filter((name) =>
      name.startsWith('media.json.version-0-'),
    );
    expect(aside).toHaveLength(1);
    expect(await readFile(path.join(folder, aside[0]!), 'utf8')).toBe(other);
    const written = JSON.parse(await readFile(file, 'utf8')) as { version: number };
    expect(written.version).toBe(1);
    expect([...(await library().links.links()).keys()]).toEqual([added.key]);
  });

  it('sets a file whose version is not a plain number aside as damaged, inside the folder', async () => {
    const file = path.join(folder, 'media.json');
    const odd = JSON.stringify({
      format: 'osu-replay-director/media',
      version: '../x/y\\z:1',
      files: {},
      links: {},
    });
    await writeFile(file, odd);
    const assets = library();
    await assets.links.add(await original('a.mp4'), DETAILS);
    const aside = (await readdir(folder)).filter((name) => name.startsWith('media.json.damaged-'));
    expect(aside).toHaveLength(1);
    expect(await readFile(path.join(folder, aside[0]!), 'utf8')).toBe(odd);
  });

  it('reads a record whose sound choice is not of this shape without one', async () => {
    const file = path.join(folder, 'media.json');
    const bad = [
      { mode: 'each' },
      { tracks: [1, 1], mix: false },
      { tracks: [-1], mix: false },
      { tracks: [0.5], mix: false },
      { tracks: [0], mix: 'yes' },
      { tracks: [0], mix: true },
    ];
    const record = (sounds: unknown) => ({
      origin: 'a.mov',
      converted: null,
      sounds,
      source: null,
    });
    const files: Record<string, unknown> = {
      [SHA]: record({ tracks: [0, 2], mix: true }),
    };
    bad.forEach((sounds, place) => {
      files[String(place).repeat(64)] = record(sounds);
    });
    await writeFile(
      file,
      JSON.stringify({ format: 'osu-replay-director/media', version: 1, files, links: {} }),
    );
    const assets = library();
    expect((await assets.links.fileRecord(SHA))?.sounds).toEqual({ tracks: [0, 2], mix: true });
    for (let place = 0; place < bad.length; place += 1) {
      const { sounds: _sounds, ...rest } = record(null);
      expect(await assets.links.fileRecord(String(place).repeat(64))).toEqual(rest);
    }
  });

  it('is set aside when it is not JSON, and a new one is made', async () => {
    const file = path.join(folder, 'media.json');
    await writeFile(file, 'this is not a registry');
    const assets = library();
    expect((await assets.links.links()).size).toBe(0);
    const added = await assets.links.add(await original('a.mp4'), DETAILS);
    const names = await readdir(folder);
    const aside = names.find((name) => name.startsWith('media.json.damaged-'));
    expect(aside).toBeDefined();
    expect(await readFile(path.join(folder, aside!), 'utf8')).toBe('this is not a registry');
    expect([...(await library().links.links()).keys()]).toEqual([added.key]);
  });

  it('keeps the entries it does not understand when it writes', async () => {
    const file = path.join(folder, 'media.json');
    const odd = { path: 5, newer: 'field' };
    const oddKey = `link-${'9'.repeat(32)}`;
    await writeFile(
      file,
      JSON.stringify({
        format: 'osu-replay-director/media',
        version: 1,
        files: {},
        links: { [oddKey]: odd },
      }),
    );
    const assets = library();
    await assets.links.add(await original('a.mp4'), DETAILS);
    const written = JSON.parse(await readFile(file, 'utf8')) as { links: Record<string, unknown> };
    expect(written.links[oddKey]).toEqual(odd);
    expect(Object.keys(written.links)).toHaveLength(2);
  });

  it('leaves no temporary file of its own behind after a day', async () => {
    const assets = library();
    const stale = path.join(folder, `media.json.${randomUUID()}.tmp`);
    await writeFile(stale, '{}');
    const old = new Date(now - 3 * 24 * 60 * 60 * 1000);
    const { utimes } = await import('node:fs/promises');
    await utimes(stale, old, old);
    await assets.removeStaleTemporaries();
    expect(await readdir(folder)).not.toContain(path.basename(stale));
  });
});

describe('reading the record', () => {
  it('is done once while the file stays as it is, however many times a file is looked up', async () => {
    const assets = library();
    const { key } = await assets.links.add(await original('a.mp4'), DETAILS);
    const before = assets.links.reads;
    for (let i = 0; i < 100; i++) await assets.resolveLinked(key);
    await assets.list();
    expect(assets.links.reads - before).toBeLessThanOrEqual(1);
  });
});

describe('a file that was written a moment ago', () => {
  it('is still being written; one dated in the future is not', () => {
    expect(isStillWriting(1000, 2000)).toBe(true);
    expect(isStillWriting(1000, 6000)).toBe(false);
    // A little ahead of the clock is a file being written; an hour ahead is a wrong clock.
    expect(isStillWriting(1500, 1000)).toBe(true);
    expect(isStillWriting(1000 + 3_600_000, 1000)).toBe(false);
  });
});

describe('network paths', () => {
  it('are told by their two leading separators', () => {
    expect(isNetworkPath('\\\\host\\share\\a.mkv')).toBe(true);
    expect(isNetworkPath('//host/share/a.mkv')).toBe(true);
    expect(isNetworkPath('\\\\?\\UNC\\host\\share\\a.mkv')).toBe(true);
    expect(isNetworkPath('D:\\captures\\a.mkv')).toBe(false);
    expect(isNetworkPath('/home/me/a.mkv')).toBe(false);
  });
});

/** A folder that cannot be written to makes the tests below meaningful only where the system keeps it so. */
const CAN_LOCK_FOLDER = process.platform !== 'win32' && process.getuid?.() !== 0;

describe.skipIf(!CAN_LOCK_FOLDER)('a registry that cannot be written', () => {
  afterEach(() => chmod(folder, 0o755).catch(() => undefined));

  it('is not changed in memory by a change that failed to be written', async () => {
    const assets = library();
    const a = await assets.links.add(await original('a.mp4'), DETAILS);
    await chmod(folder, 0o555);
    await expect(assets.links.add(await original('bb.mp4'), DETAILS)).rejects.toBeDefined();
    await chmod(folder, 0o755);
    // What is on the disk is what is held: the registration that was not written is not there.
    expect([...(await assets.links.links()).keys()]).toEqual([a.key]);
    expect([...(await library().links.links()).keys()]).toEqual([a.key]);
  });

  it('does not write over a damaged file that cannot be set aside', async () => {
    const file = path.join(folder, 'media.json');
    await writeFile(file, 'this is not a registry');
    const assets = library();
    const source = await original('a.mp4');
    await chmod(folder, 0o555);
    await expect(assets.links.add(source, DETAILS)).rejects.toMatchObject({ code: 'INTERNAL' });
    await chmod(folder, 0o755);
    expect(await readFile(file, 'utf8')).toBe('this is not a registry');
  });

  it('does not write over a file of version 0 that cannot be set aside', async () => {
    const file = path.join(folder, 'media.json');
    const other = JSON.stringify({
      format: 'osu-replay-director/media',
      version: 0,
      files: {},
      links: {},
    });
    await writeFile(file, other);
    const assets = library();
    const source = await original('a.mp4');
    await chmod(folder, 0o555);
    await expect(assets.links.add(source, DETAILS)).rejects.toMatchObject({ code: 'INTERNAL' });
    await chmod(folder, 0o755);
    expect(await readFile(file, 'utf8')).toBe(other);
  });
});

describe('the listing of a library whose record cannot be read', () => {
  it('still lists the files the library holds, and refuses to change the record', async () => {
    const assets = library();
    const held = path.join(root, 'held.mp4');
    await writeFile(held, makeMp4({ samples: [{ size: 3500, duration: 40, key: true }] }));
    const info = await assets.addFile(held, ['mp4']);
    // A folder in the place of the file: a read that fails is not an empty record.
    await mkdir(path.join(folder, 'media.json'));
    expect((await library().list()).map((asset) => asset.sha256)).toEqual([info.sha256]);
    await expect(library().links.add(await original('a.mp4'), DETAILS)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});
