import { afterEach, expect, describe, it, vi } from 'vitest';
import { recordFrameHash } from '../src/export/test-hook.ts';

/** A canvas whose pixels all have the value `level`; `reads` counts how often they are read back. */
function canvasOf(level: number, reads: { count: number }): HTMLCanvasElement {
  const gl = {
    drawingBufferWidth: 4,
    drawingBufferHeight: 2,
    getParameter: () => null,
    bindFramebuffer: () => {},
    readPixels: (...args: unknown[]) => {
      reads.count++;
      (args[6] as Uint8Array).fill(level);
    },
  };
  return { getContext: () => gl } as unknown as HTMLCanvasElement;
}

/** Draws frames 0 to 3 for a test that keeps `asked` in the storage; the hashes and the reads. */
function drawn(asked: string | null): { hashes: string[]; reads: number } {
  const snapshot = { frameHashes: [] as string[] };
  vi.stubGlobal('__ORD_TEST_HOOKS__', true);
  vi.stubGlobal('window', { __ordTestExports: { exports: { job: snapshot } } });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === 'ordTestHashFrames' ? asked : null),
  });
  const reads = { count: 0 };
  for (let index = 0; index < 4; index++) recordFrameHash('job', index, canvasOf(index, reads));
  return { hashes: snapshot.frameHashes, reads: reads.count };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the hashes of the frames an export draws', () => {
  it('are made of every frame, each its own, when a test asks for all', () => {
    expect(new Set(drawn('all').hashes).size).toBe(4);
  });

  it('are made of the frames a test names only, at their places', () => {
    const all = drawn('all').hashes;
    const { hashes, reads } = drawn('[1,3]');
    expect(reads).toBe(2);
    expect(Object.entries(hashes)).toEqual([
      ['1', all[1]],
      ['3', all[3]],
    ]);
  });

  it('are not made, and no pixels are read back, when no test asks', () => {
    expect(drawn(null)).toEqual({ hashes: [], reads: 0 });
  });
});
