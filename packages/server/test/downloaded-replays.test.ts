import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { osrFile } from '../../../test-support/osr.ts';
import type { LibraryService } from '../src/index.ts';
import { REPLAY_INDEX_VERSION } from '../src/library/replays.ts';
import { importBytes, makeTempRoot, openTestLibrary, outcome, removeTempRoot } from './helpers.ts';

let tempRoot: string;
let dataDir: string;

const replay = (score = 1000) =>
  osrFile({ beatmapMd5: 'a'.repeat(32), playerName: 'Fixture Player', score });

async function open(maxReplayBytes?: number): Promise<LibraryService> {
  const limits = maxReplayBytes === undefined ? {} : { maxReplayBytes };
  return (await openTestLibrary(dataDir, { limits })).library;
}

const indexFile = () => path.join(dataDir, 'replays', 'index.json');

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
});

afterEach(() => removeTempRoot(tempRoot));

describe('downloaded replays', () => {
  it('are imported like a file, and listed with their score id', async () => {
    const library = await open();
    const result = await library.importDownloadedReplay(replay(), {
      fileName: 'score-5000000001.osr',
      apiScoreId: 5000000001,
    });
    expect(result).toMatchObject({ path: 'score-5000000001.osr', ok: true, change: 'added' });
    const [listed] = await library.listReplays();
    expect(listed).toMatchObject({
      id: result.ok ? result.id : '',
      fileName: 'score-5000000001.osr',
      playerName: 'Fixture Player',
      apiScoreId: 5000000001,
    });
    // Read back from the index after a restart.
    expect((await (await open()).listReplays())[0]?.apiScoreId).toBe(5000000001);
  });

  it('keep the mark when the same file is imported again, from disk', async () => {
    const library = await open();
    const bytes = replay();
    await library.importDownloadedReplay(bytes, { fileName: 'score-7.osr', apiScoreId: 7 });
    const again = await importBytes(library, tempRoot, 'mine.osr', bytes);
    expect(again).toMatchObject({ ok: true, change: 'unchanged' });
    expect((await library.listReplays())[0]).toMatchObject({ fileName: 'mine.osr', apiScoreId: 7 });
  });

  it('mark a replay that was imported from a file before', async () => {
    const library = await open();
    const bytes = replay();
    await importBytes(library, tempRoot, 'mine.osr', bytes);
    expect((await library.listReplays())[0]?.apiScoreId).toBeUndefined();
    const result = await library.importDownloadedReplay(bytes, {
      fileName: 'd.osr',
      apiScoreId: 9,
    });
    expect(result).toMatchObject({ ok: true, change: 'unchanged' });
    expect((await library.listReplays())[0]?.apiScoreId).toBe(9);
  });

  it('keep their score id when the index is rebuilt', async () => {
    const library = await open();
    await library.importDownloadedReplay(replay(), { fileName: 'd.osr', apiScoreId: 11 });
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    await writeFile(
      indexFile(),
      JSON.stringify({ ...saved, indexVersion: REPLAY_INDEX_VERSION + 1 }),
    );
    expect((await (await open()).listReplays())[0]).toMatchObject({
      fileName: 'd.osr',
      apiScoreId: 11,
    });
    // Without an index the mark is lost, like the file name.
    await rm(indexFile());
    expect((await (await open()).listReplays())[0]?.apiScoreId).toBeUndefined();
  });

  it('count an index entry with a malformed score id as damaged', async () => {
    const library = await open();
    await library.importDownloadedReplay(replay(), { fileName: 'd.osr', apiScoreId: 11 });
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    saved.replays[0].apiScoreId = -3;
    await writeFile(indexFile(), JSON.stringify(saved));
    // Rebuilt from the file: listed, without the bad mark.
    const [listed] = await (await open()).listReplays();
    expect(listed?.fileName).toBe('d.osr');
    expect(listed?.apiScoreId).toBeUndefined();
  });

  it('fail like files do: too large, or not a replay', async () => {
    const small = await open(100);
    expect(
      outcome(await small.importDownloadedReplay(replay(), { fileName: 'd.osr', apiScoreId: 1 })),
    ).toEqual({ ok: false, code: 'FILE_TOO_LARGE' });
    const library = await open();
    const broken = await library.importDownloadedReplay(new Uint8Array([1, 2, 3]), {
      fileName: 'd.osr',
      apiScoreId: 1,
    });
    expect(outcome(broken)).toEqual({ ok: false, code: 'INVALID_REPLAY' });
    expect(await library.listReplays()).toEqual([]);
  });
});
