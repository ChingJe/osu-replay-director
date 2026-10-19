import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describeWithHelper,
  helperExecutable,
  SYNTHETIC_REALM,
  SYNTHETIC_REALM_FORMAT23,
} from '../../../test-support/helper.ts';
import { HelperClient } from '../src/helper/client.ts';
import type { LazerIndexLine } from '../src/helper/protocol.ts';
import { readLazerRealm } from '../src/installs/lazer/read-realm.ts';
import { SUPPORTED_REALM_FILE_FORMAT } from '../src/installs/lazer/snapshot.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const FAKE_HELPER = fileURLToPath(
  new URL('../../../test-support/fake-helper.mjs', import.meta.url),
);

let root: string;
let lazerDir: string;
let cacheDir: string;
let clients: HelperClient[];

beforeEach(async () => {
  root = await makeTempRoot();
  lazerDir = path.join(root, 'lazer');
  cacheDir = path.join(root, 'cache');
  await mkdir(lazerDir);
  clients = [];
});

afterEach(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await removeTempRoot(root);
});

function client(options: { executable: string | null; args?: string[] }): HelperClient {
  const created = new HelperClient({ ...options, cacheDir, log: () => {} });
  clients.push(created);
  return created;
}

function fakeClient(behaviour: object = {}): HelperClient {
  return client({ executable: process.execPath, args: [FAKE_HELPER, JSON.stringify(behaviour)] });
}

/** A file with a Realm header, enough for the copy step (the fake helper never opens it). */
async function writeFakeRealm(): Promise<void> {
  const bytes = Buffer.alloc(1024);
  bytes.write('T-DB', 16, 'latin1');
  bytes[20] = SUPPORTED_REALM_FILE_FORMAT;
  bytes[21] = SUPPORTED_REALM_FILE_FORMAT;
  await writeFile(path.join(lazerDir, 'client.realm'), bytes);
}

/** Every file of lazer's folder with its size, time and content hash. */
async function fingerprint(): Promise<string[]> {
  const entries = await readdir(lazerDir);
  return Promise.all(
    entries.sort().map(async (name) => {
      const file = path.join(lazerDir, name);
      const info = await stat(file);
      const hash = createHash('sha256')
        .update(await readFile(file))
        .digest('hex');
      return `${name} ${info.size} ${info.mtimeMs} ${hash}`;
    }),
  );
}

describe('readLazerRealm', () => {
  it('copies the database and has the helper read the copy', async () => {
    await writeFakeRealm();
    const read = await readLazerRealm({ client: fakeClient(), lazerDir, cacheDir });
    expect(read).toMatchObject({
      status: 'ok',
      indexPath: path.join(cacheDir, 'lazer-index.ndjson'),
      result: {
        counts: { beatmapSets: 1 },
        echo: {
          realmPath: path.join(cacheDir, 'snapshot.realm'),
          outPath: path.join(cacheDir, 'lazer-index.ndjson'),
        },
      },
    });
    // The copy is removed once read.
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('copies once more when the helper cannot open the copy', async () => {
    await writeFakeRealm();
    const errors = { 'lazer.readIndex': { code: 'REALM_OPEN_FAILED', message: 'bad', times: 1 } };
    const read = await readLazerRealm({ client: fakeClient({ errors }), lazerDir, cacheDir });
    expect(read.status).toBe('ok');
  });

  it('reports busy when no copy opens', async () => {
    await writeFakeRealm();
    const errors = { 'lazer.readIndex': { code: 'REALM_OPEN_FAILED', message: 'bad' } };
    const read = await readLazerRealm({ client: fakeClient({ errors }), lazerDir, cacheDir });
    expect(read).toEqual({ status: 'busy' });
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('reports what the schema lacks', async () => {
    await writeFakeRealm();
    const errors = {
      'lazer.readIndex': {
        code: 'REALM_SCHEMA_UNSUPPORTED',
        message: 'lacks',
        data: { missing: ['Beatmap.StarRating'] },
      },
    };
    const read = await readLazerRealm({ client: fakeClient({ errors }), lazerDir, cacheDir });
    expect(read).toEqual({
      status: 'unsupported',
      reason: 'schema',
      detail: ['Beatmap.StarRating'],
    });
  });

  it('reports a newer file format without starting the helper', async () => {
    const bytes = Buffer.alloc(1024);
    bytes.write('T-DB', 16, 'latin1');
    bytes[20] = SUPPORTED_REALM_FILE_FORMAT + 1;
    await writeFile(path.join(lazerDir, 'client.realm'), bytes);
    const helper = client({ executable: null });
    const read = await readLazerRealm({ client: helper, lazerDir, cacheDir });
    expect(read).toMatchObject({ status: 'unsupported', reason: 'formatNewer' });
    expect(helper.unavailableReason).toBeNull();
  });

  it('reports a missing database and a missing helper', async () => {
    expect(await readLazerRealm({ client: fakeClient(), lazerDir, cacheDir })).toEqual({
      status: 'notFound',
    });
    await writeFakeRealm();
    const missing = client({ executable: path.join(root, 'no-helper') });
    expect(await readLazerRealm({ client: missing, lazerDir, cacheDir })).toEqual({
      status: 'helperUnavailable',
    });
  });

  it('reports a helper that crashes while reading', async () => {
    await writeFakeRealm();
    const read = await readLazerRealm({
      client: fakeClient({ crashOn: 'lazer.readIndex' }),
      lazerDir,
      cacheDir,
    });
    expect(read).toMatchObject({ status: 'failed' });
  });

  it('passes cancellation on', async () => {
    await writeFakeRealm();
    const controller = new AbortController();
    const reading = readLazerRealm({
      client: fakeClient({ hangOn: 'lazer.readIndex' }),
      lazerDir,
      cacheDir,
      signal: controller.signal,
      onProgress: () => {},
    });
    setTimeout(() => controller.abort(), 200);
    await expect(reading).rejects.toThrow('cancelled');
  });
});

describeWithHelper('readLazerRealm with the real helper', () => {
  it("indexes the synthetic database and leaves lazer's folder as it was", async () => {
    await copyFile(SYNTHETIC_REALM, path.join(lazerDir, 'client.realm'));
    const before = await fingerprint();
    const helper = client({ executable: helperExecutable() });
    const phases = new Set<string>();

    const read = await readLazerRealm({
      client: helper,
      lazerDir,
      cacheDir,
      onProgress: (progress) => phases.add(progress.phase),
    });

    if (read.status !== 'ok') throw new Error(`read failed: ${JSON.stringify(read)}`);
    expect(read.result.counts).toEqual({
      beatmapSets: 2,
      beatmaps: 3,
      skins: 3,
      scores: 4,
      files: 13,
    });
    expect(read.result.upgradedFormat).toBe(false);
    expect(phases).toContain('done');
    const lines = (await readFile(read.indexPath, 'utf8'))
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as LazerIndexLine);
    expect(lines.map((line) => line.type)).toEqual([
      'header',
      'set',
      'set',
      'skin',
      'skin',
      'skin',
      'score',
      'score',
      'score',
      'score',
    ]);
    const header = lines[0];
    if (header?.type !== 'header') throw new Error('no header');
    expect(header.format).toBe(1);
    expect(header.schema.classes.BeatmapSet).toContain('Beatmaps');
    const normal = lines
      .flatMap((line) => (line.type === 'set' ? line.beatmaps : []))
      .find((beatmap) => beatmap.difficultyName === 'Normal');
    expect(normal).toMatchObject({
      ruleset: 'osu',
      osuFile: 'Artist - Title (Mapper) [Normal].osu',
      titleUnicode: 'タイトル',
      cs: 4.2,
      starRating: 5.25,
    });
    expect(await fingerprint()).toEqual(before);
    expect(await readdir(cacheDir)).toEqual(['lazer-index.ndjson']);
    await helper.close();
  });

  it('upgrades a copy in an older file format and leaves nothing of it behind', async () => {
    await copyFile(SYNTHETIC_REALM_FORMAT23, path.join(lazerDir, 'client.realm'));
    const before = await fingerprint();
    const read = await readLazerRealm({
      client: client({ executable: helperExecutable() }),
      lazerDir,
      cacheDir,
    });
    if (read.status !== 'ok') throw new Error(`read failed: ${JSON.stringify(read)}`);
    expect(read.result.upgradedFormat).toBe(true);
    expect(read.result.counts.beatmapSets).toBe(2);
    expect(await fingerprint()).toEqual(before);
    expect(await readdir(cacheDir)).toEqual(['lazer-index.ndjson']);
  });
});
