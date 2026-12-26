import { afterEach, describe, expect, it, vi } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { DifficultyLoader } from '../src/library/difficulty-loader.ts';
import { nextTurn } from '../../../test-support/timing.ts';

const SET_ID = 'imported:1';
const FILE = 'Artist - Title (Mapper) [Normal].osu';
const ADDED = 'Artist - Title (Mapper) [Added].osu';
const MD5 = 'a'.repeat(32);
const NEW_MD5 = 'b'.repeat(32);

/** A bridge whose set manifest lists the files that are in `files` at that moment. */
function stubBridge(files: string[] = [FILE]): void {
  vi.stubGlobal('window', {
    ord: {
      invoke: () =>
        Promise.resolve({
          ok: true,
          value: {
            id: SET_ID,
            files: Object.fromEntries(files.map((file) => [file.toLowerCase(), file])),
          },
        }),
    },
  });
}

const osuWithAr = (ApproachRate: number): Response =>
  new Response(osuFile({ difficulty: { ApproachRate } }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the detail panel’s difficulty loader', () => {
  it('reads a difficulty again after a read was stopped', async () => {
    stubBridge();
    // The first read hangs until it is aborted; later ones answer.
    let answer = false;
    vi.stubGlobal('fetch', (_url: string, init: { signal: AbortSignal }) =>
      answer
        ? Promise.resolve(new Response(osuFile()))
        : new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
    );
    const loader = new DifficultyLoader();
    const stopped = loader.load(SET_ID, FILE, MD5);
    await nextTurn();
    loader.stop();
    await expect(stopped).rejects.toThrow('aborted');
    answer = true;
    const beatmap = await loader.load(SET_ID, FILE, MD5);
    expect(beatmap).not.toBeNull();
  });

  it('reads the file again when the difficulty’s content changed', async () => {
    stubBridge();
    let approachRate = 9;
    vi.stubGlobal('fetch', () => Promise.resolve(osuWithAr(approachRate)));
    const loader = new DifficultyLoader();
    const before = await loader.load(SET_ID, FILE, MD5);
    approachRate = 5;
    const after = await loader.load(SET_ID, FILE, NEW_MD5);
    expect(before!.difficulty.approachRate).toBe(9);
    expect(after!.difficulty.approachRate).toBe(5);
  });

  it('finds a difficulty added to a set it has read before', async () => {
    const files = [FILE];
    stubBridge(files);
    vi.stubGlobal('fetch', () => Promise.resolve(osuWithAr(9)));
    const loader = new DifficultyLoader();
    await loader.load(SET_ID, FILE, MD5);
    files.push(ADDED);
    expect(await loader.load(SET_ID, ADDED, NEW_MD5)).not.toBeNull();
  });

  it('reads a difficulty again after it could not be read', async () => {
    stubBridge();
    let status = 500;
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(osuFile(), { status })));
    const loader = new DifficultyLoader();
    expect(await loader.load(SET_ID, FILE, MD5)).toBeNull();
    status = 200;
    expect(await loader.load(SET_ID, FILE, MD5)).not.toBeNull();
  });
});
