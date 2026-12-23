import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeFakeLazerInstall } from '../../../test-support/lazer-install.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { HelperClient } from '../src/helper/client.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { LazerAdapter } from '../src/installs/lazer/lazer-adapter.ts';
import { lazerCacheDir } from '../src/installs/lazer/lazer-scan.ts';
import type { ScanRequest } from '../src/installs/source-adapter.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const FAKE_HELPER = fileURLToPath(
  new URL('../../../test-support/fake-helper.mjs', import.meta.url),
);

let root: string;
let lazerRoot: string;
let cacheDir: string;
let record: string;
let helper: HelperClient;
let warnings: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  lazerRoot = path.join(root, 'lazer');
  const { indexText } = await makeFakeLazerInstall(lazerRoot, {
    sets: [
      {
        id: '0a7c4c5e-3b1f-4c55-9a51-000000000001',
        files: { 'map.osu': sampleOsuFile({ title: 'Map' }) },
        beatmaps: [{ osuFile: 'map.osu', title: 'Map' }],
      },
    ],
    scores: [
      { id: 's1', replay: osrFile({ score: 1 }) },
      // Not a replay: its header cannot be read, so it is reported and left out.
      { id: 's2', replay: new Uint8Array([1, 2, 3]), fileName: 'broken.osr' },
    ],
  });
  const indexFile = path.join(root, 'index.ndjson');
  await writeFile(indexFile, indexText);
  cacheDir = path.join(root, 'cache');
  record = path.join(root, 'record.ndjson');
  helper = new HelperClient({
    executable: process.execPath,
    args: [FAKE_HELPER, JSON.stringify({ indexFile, record })],
    cacheDir: lazerCacheDir(cacheDir),
  });
  warnings = [];
});

afterEach(async () => {
  await helper.close();
  await removeTempRoot(root);
});

function makeAdapter(): LazerAdapter {
  const settings = { stable: { mode: 'off' as const }, lazer: { mode: 'auto' as const } };
  return new LazerAdapter(
    {
      host: nodeDetectHost(),
      cacheDir,
      warn: (message) => warnings.push(message),
      settings: () => settings,
      songsFound: () => {},
    },
    // Long enough that an index with an unreadable replay is kept for every check here.
    { helper, retryMs: 10 * 60_000 },
  );
}

function check(): ScanRequest {
  return {
    root: lazerRoot,
    force: false,
    signal: new AbortController().signal,
    onProgress: () => {},
  };
}

async function helperReads(): Promise<number> {
  try {
    return (await readFile(record, 'utf-8'))
      .split('\n')
      .filter((line) => line.includes('"lazer.readIndex"')).length;
  } catch {
    return 0;
  }
}

const reports = (): number =>
  warnings.filter((message) => message.includes('could not be read and was left out')).length;

/** Removes the cached index, so that only an index kept in memory saves reading the database again. */
const dropCachedIndex = (): Promise<void> =>
  rm(path.join(lazerCacheDir(cacheDir), 'lazer-index.ndjson'));

describe('LazerAdapter', () => {
  it('keeps what an applied scan read for the next check', async () => {
    const adapter = makeAdapter();
    (await adapter.scan(check())).apply();
    expect(adapter.items?.listReplays()).toHaveLength(1);
    expect(reports()).toBe(1);
    await dropCachedIndex();
    (await adapter.scan(check())).apply();
    // The index in memory was kept: no new read, and the broken replay is not reported again.
    expect(await helperReads()).toBe(1);
    expect(reports()).toBe(1);
  });

  it('changes nothing for a scan that is not applied', async () => {
    const adapter = makeAdapter();
    await adapter.scan(check());
    expect(adapter.items).toBeNull();
    expect(reports()).toBe(1);
    await dropCachedIndex();
    await adapter.scan(check());
    // Nothing was kept: the database is read again, and the replay was not marked as reported.
    expect(await helperReads()).toBe(2);
    expect(reports()).toBe(2);
    expect(adapter.items).toBeNull();
  });

  it('takes no cached index that is not applied', async () => {
    const adapter = makeAdapter();
    await adapter.scan(check());
    const cached = await adapter.readCached(lazerRoot);
    expect(cached.scannedAt).not.toBeNull();
    expect(adapter.items).toBeNull();
    cached.apply();
    expect(adapter.items?.listBeatmapSets()).toHaveLength(1);
  });

  it('offers the sets before the replays are read, without listing anything itself', async () => {
    const adapter = makeAdapter();
    const offered: (() => void)[] = [];
    const outcome = await adapter.scan({ ...check(), partial: (apply) => offered.push(apply) });
    expect(offered).toHaveLength(1);
    // Offering lists nothing; applying it lists the sets, without the replays.
    expect(adapter.items).toBeNull();
    offered[0]!();
    expect(adapter.items?.listBeatmapSets()).toHaveLength(1);
    expect(adapter.items?.listReplays()).toHaveLength(0);
    // The outcome has the whole index.
    outcome.apply();
    expect(adapter.items?.listBeatmapSets()).toHaveLength(1);
    expect(adapter.items?.listReplays()).toHaveLength(1);
  });
});
