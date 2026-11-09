import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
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
import { sleep } from '../../../test-support/timing.ts';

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

function client(options: {
  executable: string | null;
  args?: string[];
  readIndexTimeoutMs?: number;
}): HelperClient {
  const created = new HelperClient({ ...options, cacheDir, log: () => {} });
  clients.push(created);
  return created;
}

function fakeClient(behaviour: object = {}): HelperClient {
  return client({ executable: process.execPath, args: [FAKE_HELPER, JSON.stringify(behaviour)] });
}

/** A file with a Realm header, enough for the copy step (the fake helper never opens it). */
function fakeRealmBytes(topRef = 0): Buffer {
  const bytes = Buffer.alloc(1024);
  bytes.writeBigUInt64LE(BigInt(topRef), 0);
  bytes.write('T-DB', 16, 'latin1');
  bytes[20] = SUPPORTED_REALM_FILE_FORMAT;
  bytes[21] = SUPPORTED_REALM_FILE_FORMAT;
  return bytes;
}

async function writeFakeRealm(topRef = 0): Promise<void> {
  await writeFile(path.join(lazerDir, 'client.realm'), fakeRealmBytes(topRef));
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
          realmPath: expect.stringMatching(/snapshot-[0-9a-f]{12}\.realm$/),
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

  it('copies again when the helper dies reading the copy, and does not give the helper up', async () => {
    await writeFakeRealm();
    const helper = fakeClient({ crashOn: 'lazer.readIndex' });
    let topRef = 0;
    const logs: string[] = [];
    // More crashes than the restart limit allows: a corrupt copy is not a broken helper. lazer
    // commits a write between the two copies of each read, so each read is "busy".
    for (let read = 0; read < 3; read++) {
      const result = await readLazerRealm({
        client: helper,
        lazerDir,
        cacheDir,
        log: (line) => {
          logs.push(line);
          if (line.includes('(EXITED)')) {
            topRef += 8;
            writeFileSync(path.join(lazerDir, 'client.realm'), fakeRealmBytes(topRef));
          }
        },
      });
      expect(result).toEqual({ status: 'busy' });
    }
    expect(helper.unavailableReason).toBeNull();
    expect(logs.filter((line) => line.includes('(EXITED)'))).toHaveLength(6);
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('reports a failure when the helper dies on two copies of the same unchanged file', async () => {
    await writeFakeRealm();
    const helper = fakeClient({ crashOn: 'lazer.readIndex' });
    const read = await readLazerRealm({ client: helper, lazerDir, cacheDir });
    expect(read).toMatchObject({ status: 'failed' });
    expect(helper.unavailableReason).toBeNull();
    const errors = { 'lazer.readIndex': { code: 'INTERNAL', message: 'odd' } };
    const internal = await readLazerRealm({ client: fakeClient({ errors }), lazerDir, cacheDir });
    expect(internal).toMatchObject({ status: 'failed' });
  });

  it('does not copy again when the client is closed during the read', async () => {
    await writeFakeRealm();
    const record = path.join(root, 'record.ndjson');
    const helper = fakeClient({ hangOn: 'lazer.readIndex', record });
    let copies = 0;
    const reading = readLazerRealm({
      client: helper,
      lazerDir,
      cacheDir,
      snapshot: {
        copy: async (from, to) => {
          copies++;
          await copyFile(from, to);
        },
      },
    });
    // Close once the helper has the request.
    const deadline = Date.now() + 5_000;
    while (!(await readFile(record, 'utf8').catch(() => '')).includes('lazer.readIndex')) {
      if (Date.now() > deadline) throw new Error('the request never arrived');
      await sleep(20);
    }
    await helper.close();
    expect(await reading).toEqual({ status: 'helperUnavailable' });
    expect(copies).toBe(1);
  });

  it('copies again after an internal error', async () => {
    await writeFakeRealm();
    const errors = { 'lazer.readIndex': { code: 'INTERNAL', message: 'odd', times: 1 } };
    const read = await readLazerRealm({ client: fakeClient({ errors }), lazerDir, cacheDir });
    expect(read.status).toBe('ok');
  });

  it('reports a timeout as a failure', async () => {
    await writeFakeRealm();
    const helper = client({
      executable: process.execPath,
      args: [FAKE_HELPER, JSON.stringify({ hangOn: 'lazer.readIndex' })],
      readIndexTimeoutMs: 200,
    });
    const read = await readLazerRealm({ client: helper, lazerDir, cacheDir });
    expect(read).toMatchObject({ status: 'failed' });
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')(
    'logs a file it cannot remove instead of failing the read',
    async () => {
      await writeFakeRealm();
      // A folder whose entries cannot be removed (no write permission), named like a copy.
      const stuck = path.join(cacheDir, 'snapshot-stuck');
      await mkdir(stuck, { recursive: true });
      await writeFile(path.join(stuck, 'file'), 'x');
      await chmod(stuck, 0o555);
      const logs: string[] = [];
      try {
        const read = await readLazerRealm({
          client: fakeClient(),
          lazerDir,
          cacheDir,
          log: (line) => logs.push(line),
        });
        expect(read.status).toBe('ok');
        expect(logs.some((line) => line.includes('Could not remove snapshot-stuck'))).toBe(true);
      } finally {
        await chmod(stuck, 0o755);
      }
    },
  );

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

  it('survives corrupt copies: every read ends cleanly and the helper stays usable', async () => {
    // Random bytes changed after the header, with a fixed seed (a small linear congruential
    // generator), like a copy torn by lazer writing during it. Realm's native code may abort
    // the helper on such a file; the read must still end cleanly and keep the helper usable.
    // The file does not change between the two copies of a read, so a file that kills the
    // helper twice is reported as failed; one it cannot open, as busy.
    const base = await readFile(SYNTHETIC_REALM);
    let seed = 12345;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const helper = client({ executable: helperExecutable() });
    const outcomes = new Map<string, number>();
    for (let i = 0; i < 12; i++) {
      const bytes = Buffer.from(base);
      for (let k = 0; k < 16; k++) {
        bytes[24 + Math.floor(random() * (bytes.length - 24))] = Math.floor(random() * 256);
      }
      await writeFile(path.join(lazerDir, 'client.realm'), bytes);
      const read = await readLazerRealm({ client: helper, lazerDir, cacheDir });
      expect(['ok', 'busy', 'unsupported', 'failed']).toContain(read.status);
      outcomes.set(read.status, (outcomes.get(read.status) ?? 0) + 1);
    }
    expect(helper.unavailableReason).toBeNull();
    // The helper still reads an intact copy afterwards.
    await copyFile(SYNTHETIC_REALM, path.join(lazerDir, 'client.realm'));
    expect((await readLazerRealm({ client: helper, lazerDir, cacheDir })).status).toBe('ok');
    expect((await readdir(cacheDir)).filter((name) => name.startsWith('snapshot-'))).toEqual([]);
    console.info(`corrupt copies: ${JSON.stringify(Object.fromEntries(outcomes))}`);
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
