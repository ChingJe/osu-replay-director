import { mkdir, readFile, readdir, rename, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import type { FileRecord, LinkRecord } from '../src/media/link-registry.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const DAY = 24 * 60 * 60 * 1000;
const [A, B, C] = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)] as const;
const LINK = `link-${'1'.repeat(32)}`;

let root: string;
let folder: string;
let now: number;
let inUse: string[];
let writes: number;
let reads: number;
let warned: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'assets');
  await mkdir(folder);
  now = Date.now();
  inUse = [];
  writes = 0;
  reads = 0;
  warned = [];
  for (const sha256 of [A, B, C]) await put(sha256);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

const library = (): AssetLibrary =>
  new AssetLibrary({
    folder: () => folder,
    inUse: async () => {
      reads++;
      return inUse;
    },
    usesChanged: () => writes,
    now: () => now,
    warn: (message) => warned.push(message),
  });

const fileOf = (sha256: string): string => path.join(folder, `${sha256}.gif`);
const trashOf = (file: string): string => path.join(root, `trash ${path.basename(file)}`);

async function put(sha256: string): Promise<void> {
  await writeFile(fileOf(sha256), 'x');
  await utimes(fileOf(sha256), 0, 0);
}
const trash = (file: string): Promise<void> => rename(file, trashOf(file));
const restore = (sha256: string): Promise<void> => rename(trashOf(fileOf(sha256)), fileOf(sha256));

/** A trash that does `then` once, after the first file. */
function trashThen(then: () => void): (file: string) => Promise<void> {
  let done = false;
  return async (file) => {
    await trash(file);
    if (!done) then();
    done = true;
  };
}

async function held(): Promise<string[]> {
  return (await readdir(folder)).filter((name) => name.endsWith('.gif')).map((name) => name[0]!);
}

const link = (patch: Partial<LinkRecord> = {}): LinkRecord => ({
  path: '/videos/take.mp4',
  name: 'take.mp4',
  bytes: 1,
  mtimeMs: 1,
  head: 'h',
  tail: 't',
  type: 'mp4',
  durationMs: 1000,
  linkedAt: '2026-01-01T00:00:00.000Z',
  sounds: { tracks: [], mix: false },
  copy: null,
  video: true,
  ...patch,
});
const writeList = (links: Record<string, LinkRecord>): Promise<void> =>
  writeFile(
    path.join(folder, 'media.json'),
    JSON.stringify({ format: 'osu-replay-director/media', version: 1, files: {}, links }),
  );

describe('a file that something comes to use while the ones before it go', () => {
  it('stays, and is told apart', async () => {
    const use = trashThen(() => {
      inUse = [C];
      writes++;
    });
    expect(await library().removeUnused([], use, [A, B, C])).toEqual({
      removed: 2,
      kept: [expect.objectContaining({ sha256: C, reason: 'used' })],
    });
    expect(await held()).toEqual(['c']);
    // What is in use was read at the start and after the one change, not for each file.
    expect(reads).toBe(2);
  });

  it('stays when it is a link', async () => {
    await writeList({ [LINK]: link() });
    const use = trashThen(() => {
      inUse = [LINK];
      writes++;
    });
    const answer = await library().removeUnused([], use, [A, LINK]);
    expect(answer).toEqual({ removed: 1, kept: [expect.objectContaining({ sha256: LINK })] });
    expect(await library().links.link(LINK)).not.toBeNull();
  });

  it('stays when it is the copy a link reads now', async () => {
    await writeList({ [LINK]: link() });
    inUse = [LINK];
    const assets = library();
    let copied = false;
    const answer = await assets.removeUnused([], async (file) => {
      await trash(file);
      if (!copied) await assets.links.setCopy(LINK, C);
      copied = true;
    });
    expect(answer.removed).toBe(2);
    expect(await held()).toEqual(['c']);
  });

  it('stays with those after it when what is in use cannot be read any more', async () => {
    const assets = library();
    const answer = await assets.removeUnused(
      [],
      trashThen(() => {
        writes++;
        inUse = null as never;
      }),
      [A, B, C],
    );
    const note = expect.stringContaining('could not be read') as string;
    expect(answer).toEqual({
      removed: 1,
      kept: [expect.objectContaining({ note }), expect.objectContaining({ note })],
    });
    expect(await held()).toEqual(['b', 'c']);
    expect(warned).not.toEqual([]);
  });

  it('is told apart too when it was used before the first went', async () => {
    inUse = [B];
    expect(await library().removeUnused([], trash, [B])).toEqual({
      removed: 0,
      kept: [expect.objectContaining({ sha256: B })],
    });
  });
});

describe('what is recorded of a file moved to the trash', () => {
  const record: FileRecord = {
    origin: 'take.mov',
    converted: 'HEVC MOV → H.264 MP4',
    sounds: { tracks: [0], mix: false },
    source: { bytes: 1, head: 'h', tail: 't', options: 'o' },
    beatmapVideo: { title: 'Artist - Title [Normal]', source: 'stable' },
  };
  const recordA = async (): Promise<void> => {
    await writeFile(
      path.join(folder, 'names.json'),
      JSON.stringify({ [A]: 'take.gif', [B]: 'b.gif', [C]: 'c.gif' }),
    );
    await library().links.recordFile(A, record);
  };
  const names = async (): Promise<string> => readFile(path.join(folder, 'names.json'), 'utf8');

  it.each([
    ['one clean-up', (assets: AssetLibrary) => assets.removeUnused([], trash, [A])],
    ['a delete of its own', (assets: AssetLibrary) => assets.trash(A, trash)],
  ])('is there for 30 days after %s, whatever is cleaned up next', async (_name, remove) => {
    await recordA();
    await remove(library());
    await library().removeUnused([], trash, [B]);
    now += 29 * DAY;
    await library().removeUnused([], trash, [C]);
    await library().forgetLongMissing();
    await restore(A);
    expect(await library().list()).toMatchObject([
      {
        sha256: A,
        name: 'Artist - Title [Normal]',
        converted: record.converted,
        beatmapVideo: record.beatmapVideo,
      },
    ]);
    expect(await library().links.convertedFrom(record.source!)).toBe(A);
    expect(await names()).toContain('take.gif');
  });

  it('is forgotten by a clean-up 30 days later', async () => {
    await recordA();
    await library().removeUnused([], trash, [A]);
    now += 30 * DAY;
    await library().removeUnused([], trash, []);
    expect(await names()).not.toContain('take.gif');
    expect(await library().links.fileRecord(A)).toBeNull();
  });

  it.each([
    ['clean-up', (assets: AssetLibrary) => assets.removeUnused([], trash, [A])],
    ['delete', (assets: AssetLibrary) => assets.trash(A, trash)],
  ])('is kept for 30 days from the last %s of a file put back before', async (_name, remove) => {
    await recordA();
    await library().removeUnused([], trash, [A]);
    now += 29 * DAY;
    await restore(A);
    await remove(library());
    now += 2 * DAY;
    await library().forgetLongMissing();
    expect(await names()).toContain('take.gif');
  });
});

describe('a list of links that cannot be written', () => {
  it('leaves the files moved told as moved, and the links as left', async () => {
    await writeList({ [LINK]: link() });
    const assets = library();
    vi.spyOn(assets.links, 'removeUnused').mockRejectedValue(new Error('disk full'));
    expect(await assets.removeUnused([], trash, [A, LINK])).toEqual({
      removed: 1,
      linksLeft: [LINK],
    });
    expect(await held()).toEqual(['b', 'c']);
  });

  it('counts a link as gone when only its caches could not be removed', async () => {
    await writeList({ [LINK]: link() });
    const assets = new AssetLibrary({
      folder: () => folder,
      inUse: async () => [],
      forgetCaches: () => Promise.reject(new Error('busy')),
    });
    expect(await assets.removeUnused([], trash, [LINK])).toEqual({ removed: 1, links: 1 });
  });

  it('leaves the answer whole when the old records cannot be forgotten', async () => {
    await writeList({});
    const assets = library();
    vi.spyOn(assets.links, 'sweepMissing').mockRejectedValue(new Error('disk full'));
    vi.spyOn(assets.links, 'restartMissing').mockRejectedValue(new Error('disk full'));
    expect(await assets.removeUnused([], trash, [A])).toEqual({ removed: 1 });
    expect(warned).toHaveLength(2);
  });
});
