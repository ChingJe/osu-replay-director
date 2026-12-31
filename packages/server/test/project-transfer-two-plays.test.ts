/** A project of two plays taken to another computer. Every player and score here is made up. */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectArchive, ProjectMeta, ProjectPack } from '@ord/core';
import { PROJECT_ARCHIVE_FORMAT, PROJECT_ARCHIVE_LIMITS, newProjectId } from '@ord/core';
import type { ZipEntry } from '../../../test-support/archives.ts';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { TINY_PNG_SHA256 } from '../../../test-support/layout-presets.ts';
import { osrFile } from '../../../test-support/osr.ts';
import type { AppServices } from '../src/app-services.ts';
import { openZip, readDirectory, readEntryBytes } from '../src/fs/zip.ts';
import { importBytes, makeZip, sampleOsuFile } from './helpers.ts';
import {
  root,
  useComputers,
  start,
  addPicture,
  exportProject,
  hashOf,
  events,
} from './transfer-computers.ts';

useComputers();

const ALPHA = 'Nobody Alpha';
const BRAVO = 'Nobody Bravo';

/** A second player's website data, which only `others` holds. */
const WEBSITE = {
  boards: [],
  avatars: [],
  pictures: [],
  others: [{ play: 2, topPlays: { value: null, fetchedAt: 1_500_000_000_000 } }],
};

async function folderFor(name: string): Promise<string> {
  const dir = path.join(root, `${name}-files`);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function addSet(computer: AppServices, name: string): Promise<string> {
  await importBytes(
    computer.library,
    await folderFor(name),
    'set.osz',
    makeZip([{ name: 'Easy.osu', data: sampleOsuFile() }]),
  );
  const [info] = await computer.library.listBeatmapSets();
  return info!.difficulties[0]!.md5;
}

const replayOf = (md5: string | null, playerName: string, n300: number): Uint8Array =>
  osrFile({ beatmapMd5: md5, playerName, counts: { n300, n100: 1, n50: 0, miss: 0 } });

async function addReplay(computer: AppServices, name: string, bytes: Uint8Array): Promise<string> {
  const file = `${sha256Hex(bytes).slice(0, 8)}.osr`;
  const added = await importBytes(computer.library, await folderFor(name), file, bytes);
  if (!added.ok) throw new Error('import failed');
  return added.id;
}

/** Computer `a` with a beatmap set, two replays of it, a picture and a project of the two. */
async function withPair() {
  const a = await start('a');
  const md5 = await addSet(a, 'a');
  const files = [replayOf(md5, ALPHA, 3), replayOf(md5, BRAVO, 2)];
  const ids = [await addReplay(a, 'a', files[0]!), await addReplay(a, 'a', files[1]!)];
  const hashes = ids.map(hashOf);
  await addPicture(a, 'a-files');
  const plays = hashes.map((hash) => ({ kind: 'replay', hash }) as const);
  const meta: ProjectMeta = {
    name: 'Both',
    plays: [...plays],
    players: [ALPHA, BRAVO],
    title: 'Artist - Song [Easy]',
    subtitle: `Replay by ${ALPHA}`,
    beatmapMd5: md5,
    durationMs: 60_000,
    mediaCount: 0,
    createdAt: 1_700_000_000_000,
  };
  const project = {
    timeline: { others: [{ play: 2, replay: plays[1], playExtent: { start: 5, end: 900 } }] },
    layout: { elements: [{ picture: TINY_PNG_SHA256 }] },
    website: WEBSITE,
  };
  const id = newProjectId();
  await a.projects.save(id, meta, project, true);
  return { a, id, md5, files, ids, hashes, meta, project, key: `replay:${hashes[0]!}` };
}

type Pair = Awaited<ReturnType<typeof withPair>>;

async function exported(pair: Pair, choose: Partial<ProjectPack> = {}, fileName = 'out') {
  return exportProject(pair.a, pair.key, true, `${fileName}.ordproject`, (plan) => ({
    assets: plan.assets.map((asset) => asset.sha256),
    replays: pair.hashes,
    beatmapSet: true,
    website: true,
    ...choose,
  }));
}

async function unpacked(file: string): Promise<Map<string, Buffer>> {
  const zip = await openZip(file);
  const refused = (problem: string) => {
    throw new Error(problem);
  };
  try {
    const { byName } = await readDirectory(zip, 100, refused);
    const found = new Map<string, Buffer>();
    for (const [name, entry] of byName) {
      found.set(name, await readEntryBytes(zip, entry, 1024 * 1024, refused));
    }
    return found;
  } finally {
    zip.close();
  }
}

const replayIds = async (computer: AppServices): Promise<string[]> =>
  (await computer.library.listReplays()).map((replay) => hashOf(replay.id)).sort();

async function imported(computer: AppServices, file: string) {
  const preview = await computer.projects.previewImport(file);
  const result = await computer.projects.import(file, preview.sha256);
  return { preview, result, stored: await computer.projects.get(result.id) };
}

describe('the export of a project of two plays', () => {
  it('tells of each replay, the first play’s first', async () => {
    const pair = await withPair();
    const plan = await pair.a.projects.exportPlan(pair.id);
    expect(plan.replays).toMatchObject([
      { hash: pair.hashes[0], player: ALPHA, bytes: pair.files[0]!.length },
      { hash: pair.hashes[1], player: BRAVO, bytes: pair.files[1]!.length },
    ]);
    expect(plan.replays[1]!.replay).toMatchObject({ playerName: BRAVO, client: 'stable' });
  });

  it('writes a version 3 file with each replay under its hash and the beatmap set once', async () => {
    const pair = await withPair();
    const { file, result } = await exported(pair);
    expect(result).toMatchObject({ replays: 2, beatmapSet: true, notices: [] });
    const entries = await unpacked(file);
    expect([...entries.keys()]).toEqual([
      'project.json',
      `assets/${TINY_PNG_SHA256}.png`,
      `replays/${pair.hashes[0]}.osr`,
      `replays/${pair.hashes[1]}.osr`,
      'beatmapset.osz',
    ]);
    expect(entries.get(`replays/${pair.hashes[1]}.osr`)).toEqual(Buffer.from(pair.files[1]!));
    const json = JSON.parse(entries.get('project.json')!.toString()) as ProjectArchive;
    // What 0.4.1 reads to tell a newer file from a damaged one.
    expect(json).toMatchObject({ format: PROJECT_ARCHIVE_FORMAT, version: 3 });
    expect(PROJECT_ARCHIVE_FORMAT).toBe('osu-replay-director/project-archive');
    expect(json).not.toHaveProperty('replay');
    expect(json).toMatchObject({
      replays: pair.files.map((bytes) => ({ bytes: bytes.length, sha256: sha256Hex(bytes) })),
    });
  });

  it('leaves out a replay that can no longer be read, and says whose', async () => {
    const pair = await withPair();
    const location = await pair.a.library.listReplays();
    const first = location.find((replay) => hashOf(replay.id) === pair.hashes[0])!;
    await pair.a.library.deleteItems([{ kind: 'replays', id: first.id }], (file) => rm(file));
    const plan = await pair.a.projects.exportPlan(pair.id);
    expect(plan.replays).toMatchObject([
      { player: ALPHA, replay: null, bytes: null },
      { player: BRAVO, bytes: pair.files[1]!.length },
    ]);
    const { result } = await exported(pair);
    expect(result).toMatchObject({
      replays: 1,
      unread: [pair.hashes[0]],
      notices: [],
    });
  });

  it('leaves out a replay whose file holds another since it was imported', async () => {
    const pair = await withPair();
    const file = await pair.a.library.itemPath({ kind: 'replays', id: pair.ids[1]! });
    await writeFile(file, replayOf(pair.md5, BRAVO, 1));
    const { result } = await exported(pair);
    expect(result).toMatchObject({
      replays: 1,
      unread: [pair.hashes[1]],
      notices: [],
    });
  });

  it('neither offers nor packs a replay over the limit', async () => {
    const pair = await withPair();
    // The library imports no replay this large: it is put where an imported one is kept.
    const large = new Uint8Array(PROJECT_ARCHIVE_LIMITS.replayBytes + 1);
    large.set(pair.files[1]!);
    const hash = sha256Hex(large).slice(0, 32);
    const listed = await pair.a.library.listReplays();
    const of = listed.find((replay) => hashOf(replay.id) === pair.hashes[1])!;
    const kept = await pair.a.library.itemPath({ kind: 'replays', id: of.id });
    await writeFile(path.join(path.dirname(kept), `${hash}.osr`), large);
    vi.spyOn(pair.a.library, 'listReplays').mockResolvedValue([
      ...listed,
      { ...of, id: `imported:${hash}`, alsoIn: [] },
    ]);
    const stored = await pair.a.projects.get(pair.id);
    if (stored.status !== 'ok') throw new Error('not stored');
    const id = newProjectId();
    const meta: ProjectMeta = {
      ...pair.meta,
      name: 'Large',
      plays: [pair.meta.plays[0]!, { kind: 'replay', hash }],
    };
    const [other] = pair.project.timeline.others;
    const timeline = { others: [{ ...other!, replay: meta.plays[1]! }] };
    await pair.a.projects.save(id, meta, { ...pair.project, timeline }, true);
    const plan = await pair.a.projects.exportPlan(id);
    expect(plan.replays.map(({ bytes }) => bytes)).toEqual([pair.files[0]!.length, null]);
    const written = await exportProject(pair.a, `replay:${pair.hashes[0]!}`, true, 'large', () => ({
      assets: [],
      replays: [pair.hashes[0]!, hash],
      beatmapSet: false,
      website: false,
    }));
    expect(written.result).toMatchObject({ replays: 1, unread: [hash] });
  });

  it('refuses a replay that is not one of the project', async () => {
    const pair = await withPair();
    await expect(exported(pair, { replays: ['f'.repeat(32)] })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'A replay to pack is not one the project uses.',
    });
  });
});

describe('the import of a project of two plays', () => {
  it('arrives in an empty library as it was', async () => {
    const pair = await withPair();
    const { file } = await exported(pair);
    const b = await start('b');
    const { preview, result, stored } = await imported(b, file);
    expect(preview).toMatchObject({
      beatmap: 'included',
      replays: [
        { hash: pair.hashes[0], player: ALPHA, state: 'included' },
        { hash: pair.hashes[1], player: BRAVO, state: 'included' },
      ],
    });
    expect(preview.replays[1]!.replay).toMatchObject({ playerName: BRAVO, client: 'stable' });
    expect(result).toMatchObject({ name: 'Both', beatmap: 'in-library', notices: [] });
    expect([...result.changed].sort()).toEqual(['replays', 'songs']);
    expect(stored).toMatchObject({ status: 'ok', version: 3 });
    expect(stored.status === 'ok' && stored.project).toEqual(pair.project);
    expect(stored.status === 'ok' && { ...stored.meta, createdAt: 0 }).toEqual({
      ...pair.meta,
      createdAt: 0,
    });
    expect(await replayIds(b)).toEqual([...pair.hashes].sort());
    expect(await b.library.listBeatmapSets()).toHaveLength(1);
  });

  it('tells that the projects changed', async () => {
    const pair = await withPair();
    const { file } = await exported(pair);
    const b = await start('b');
    events.length = 0;
    await imported(b, file);
    expect(events).toContain('projects.changed');
  });

  it.each<[string, number[], boolean]>([
    ['the first replay alone', [0], true],
    ['the second replay alone', [1], true],
    ['no replay', [], true],
    ['both replays without the beatmap set', [0, 1], false],
  ])('takes a file that holds %s', async (_, kept, beatmapSet) => {
    const pair = await withPair();
    const { file, result: written } = await exported(pair, {
      replays: kept.map((index) => pair.hashes[index]!),
      beatmapSet,
    });
    expect(written).toMatchObject({ replays: kept.length, notices: [] });
    const b = await start('b');
    const { preview, result, stored } = await imported(b, file);
    expect(preview.replays.map(({ state }) => state)).toEqual(
      [0, 1].map((index) => (kept.includes(index) ? 'included' : 'missing')),
    );
    expect(preview.replays.map(({ player }) => player)).toEqual([ALPHA, BRAVO]);
    expect(result.notices).toEqual([]);
    expect(stored.status === 'ok' && stored.project).toEqual(pair.project);
    expect(await replayIds(b)).toEqual(kept.map((index) => pair.hashes[index]!).sort());
    expect(await b.library.listBeatmapSets()).toHaveLength(beatmapSet ? 1 : 0);
  });

  it.each<[string, number[], boolean]>([
    ['the second replay', [1], true],
    ['both replays', [0, 1], true],
    ['both replays, the file holding neither', [0, 1], false],
  ])('does not add again what the library has: %s', async (_, had, packed) => {
    const pair = await withPair();
    const { file } = await exported(pair, packed ? {} : { replays: [] });
    const b = await start('b');
    await addSet(b, 'b');
    for (const index of had) await addReplay(b, 'b', pair.files[index]!);
    const { preview, result } = await imported(b, file);
    expect(preview.replays.map(({ state }) => state)).toEqual(
      [0, 1].map((index) => (had.includes(index) ? 'in-library' : 'included')),
    );
    expect(result.changed).toEqual(had.length === 2 ? [] : ['replays']);
    expect(await replayIds(b)).toEqual([...pair.hashes].sort());
    expect(await b.library.listBeatmapSets()).toHaveLength(1);
  });

  it('says whose replay the library refused', async () => {
    const pair = await withPair();
    const { file } = await exported(pair, { beatmapSet: false });
    const b = await start('b');
    const preview = await b.projects.previewImport(file);
    const real = b.library.importPaths.bind(b.library);
    const spy = vi
      .spyOn(b.library, 'importPaths')
      .mockImplementationOnce(real)
      .mockResolvedValueOnce([
        { ok: false, path: 'replay.osr', error: { code: 'NO_SPACE', message: 'Full.' } },
      ]);
    const result = await b.projects.import(file, preview.sha256);
    spy.mockRestore();
    expect(result.refused).toEqual([{ hash: pair.hashes[1], reason: 'Full.' }]);
    expect(result.notices).toEqual([]);
    expect(await replayIds(b)).toEqual([pair.hashes[0]]);
  });
});

/** `project.json` of a file of two plays, as far as a test changes it. */
interface PairJson {
  version: number;
  replay?: unknown;
  replays?: { bytes: number; sha256: string }[];
  meta: { beatmapMd5: string | null; plays: { hash: string }[] };
  project: { timeline: { others?: { replay: { hash: string } }[] } };
}

describe('a file of two plays that is not one', () => {
  /** The exported file of a pair, changed by `change` and zipped again. */
  async function changed(
    change: (json: PairJson, entries: Map<string, Buffer>) => void,
  ): Promise<string> {
    const pair = await withPair();
    const { file } = await exported(pair, { beatmapSet: false, website: false });
    const entries = await unpacked(file);
    const json = JSON.parse(entries.get('project.json')!.toString()) as PairJson;
    change(json, entries);
    entries.set('project.json', Buffer.from(JSON.stringify(json)));
    const made: ZipEntry[] = [...entries].map(([name, data]) => ({ name, data }));
    const bad = path.join(root, 'bad.ordproject');
    await writeFile(bad, makeZip(made));
    return bad;
  }

  const nameOf = (entries: Map<string, Buffer>, index: number) =>
    [...entries.keys()].filter((name) => name.startsWith('replays/'))[index]!;

  /** Puts `bytes` in the place of the replay of play `index`, listed as they are. */
  const put = (json: PairJson, entries: Map<string, Buffer>, index: number, bytes: Uint8Array) => {
    entries.delete(`replays/${json.meta.plays[index]!.hash}.osr`);
    const sha256 = sha256Hex(bytes);
    const hash = sha256.slice(0, 32);
    entries.set(`replays/${hash}.osr`, Buffer.from(bytes));
    json.replays![index] = { bytes: bytes.length, sha256 };
    json.meta.plays[index]!.hash = hash;
    if (index === 1) json.project.timeline.others![0]!.replay.hash = hash;
  };
  const second = (json: PairJson, entries: Map<string, Buffer>, bytes: Uint8Array) =>
    put(json, entries, 1, bytes);

  it.each<[string, Parameters<typeof changed>[0], string]>([
    [
      'lacks a replay it lists',
      (_, entries) => entries.delete(nameOf(entries, 1)),
      'a replay is missing',
    ],
    [
      'lists one replay twice',
      (json) => (json.replays![1] = json.replays![0]!),
      'replays[1] must be a replay not listed before',
    ],
    [
      'lists a replay of no play',
      (json) => (json.replays![1] = { bytes: 9, sha256: 'e'.repeat(64) }),
      'replays[1].sha256 must be that of a replay of the project',
    ],
    [
      'holds a replay of another beatmap',
      (json, entries) => second(json, entries, replayOf('d'.repeat(32), BRAVO, 2)),
      'a replay in it is of another beatmap',
    ],
    [
      'holds two replays of two beatmaps, the project naming none',
      (json, entries) => {
        json.meta.beatmapMd5 = null;
        second(json, entries, replayOf('d'.repeat(32), BRAVO, 2));
      },
      'a replay in it is of another beatmap',
    ],
    [
      'holds a replay that names no beatmap, the project naming none',
      (json, entries) => {
        json.meta.beatmapMd5 = null;
        put(json, entries, 0, replayOf(null, ALPHA, 3));
      },
      'a replay in it is of another beatmap',
    ],
    [
      'holds a file that is no replay',
      (json, entries) => second(json, entries, Buffer.from('not a replay')),
      'a replay in it cannot be read',
    ],
    [
      'lies about the size of a replay',
      (json) => (json.replays![1]!.bytes += 1),
      'a replay is not the size listed',
    ],
    [
      'holds other bytes than a replay’s hash',
      (_, entries) => {
        const bytes = Buffer.from(entries.get(nameOf(entries, 1))!);
        bytes[bytes.length - 1]! ^= 1;
        entries.set(nameOf(entries, 1), bytes);
      },
      'a replay is not the file listed',
    ],
    [
      'has a replay in a folder above',
      (_, entries) => entries.set('replays/../x.osr', Buffer.from('x')),
      'replays/../x.osr has no place in a project',
    ],
    [
      'has the replay of a file of one play too',
      (_, entries) => entries.set('replay.osr', Buffer.from('x')),
      'replay.osr is not a file the project lists',
    ],
    [
      'says it is of version 2',
      (json) => {
        json.version = 2;
        json.replay = json.replays![0];
        delete json.replays;
      },
      'project must be one with a single play',
    ],
    [
      'has one play in its time line',
      (json) => delete json.project.timeline.others,
      'project must be one with the two plays the file names',
    ],
  ])('is refused when it %s, and leaves nothing', async (_, change, why) => {
    const file = await changed(change);
    const b = await start('b');
    const refusal = {
      code: 'INVALID_ARCHIVE',
      message: `This is not a usable project file: ${why}.`,
    };
    await expect(b.projects.previewImport(file)).rejects.toMatchObject(refusal);
    await expect(b.projects.import(file, sha256Hex(await readFile(file)))).rejects.toMatchObject(
      refusal,
    );
    expect(await b.projects.list()).toEqual([]);
    expect(await b.library.listReplays()).toEqual([]);
    expect(await b.assets.list()).toEqual([]);
    const left = await readdir(path.join(root, 'b', 'library', 'assets')).catch(() => []);
    expect(left.filter((name) => name !== 'names.json')).toEqual([]);
  });
});
