import { afterEach, describe, expect, it, vi } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { DifficultyLoader } from '../src/shell/difficulty-loader.ts';

const SET_ID = 'imported:1';
const FILE = 'Artist - Title (Mapper) [Normal].osu';

/** A bridge whose set manifest lists `FILE`. */
function stubBridge(): void {
  vi.stubGlobal('window', {
    ord: {
      invoke: () =>
        Promise.resolve({ ok: true, value: { id: SET_ID, files: { [FILE.toLowerCase()]: FILE } } }),
      pathForFile: () => '',
    },
  });
}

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
    const stopped = loader.load(SET_ID, FILE);
    await new Promise((resolve) => setTimeout(resolve, 0));
    loader.stop();
    await expect(stopped).rejects.toThrow('aborted');
    answer = true;
    const beatmap = await loader.load(SET_ID, FILE);
    expect(beatmap).not.toBeNull();
  });
});
