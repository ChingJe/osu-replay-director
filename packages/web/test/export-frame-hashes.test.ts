import { afterEach, expect, describe, it, vi } from 'vitest';
import { recordFrameHash } from '../src/export/test-hook.ts';

type Snapshot = NonNullable<Window['__ordTestExports']>['exports'][string];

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

describe('the hashes of the halves of a frame', () => {
  const [RED, BLUE] = [0xff0000ff, 0xffff0000];
  /** Two rows of four pixels. */
  function halvesOf(rows: readonly number[]) {
    const snapshot: { halves?: Snapshot['halves'] } = {};
    vi.stubGlobal('__ORD_TEST_HOOKS__', true);
    vi.stubGlobal('window', { __ordTestExports: { exports: { job: snapshot } } });
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === 'ordTestHashHalves' ? 'all' : null),
    });
    const gl = {
      drawingBufferWidth: 4,
      drawingBufferHeight: 2,
      getParameter: () => null,
      bindFramebuffer: () => {},
      readPixels: (...args: unknown[]) => {
        (args[6] as Uint8Array).set(new Uint8Array(Uint32Array.from(rows).buffer));
      },
    };
    recordFrameHash('job', 0, { getContext: () => gl } as unknown as HTMLCanvasElement);
    return snapshot.halves![0]!;
  }

  it('change with a pixel of that half alone, in any row', () => {
    const plain = halvesOf(Array.from({ length: 8 }, () => RED));
    for (let changed = 0; changed < 8; changed++) {
      const found = halvesOf(Array.from({ length: 8 }, (_, i) => (i === changed ? BLUE : RED)));
      const onLeft = changed % 4 < 2;
      expect(found.left.hash === plain.left.hash, `pixel ${changed}`).toBe(!onLeft);
      expect(found.right.hash === plain.right.hash, `pixel ${changed}`).toBe(onLeft);
      expect([found.left.varied, found.right.varied]).toEqual([onLeft, !onLeft]);
    }
    expect([plain.left.varied, plain.right.varied]).toEqual([false, false]);
  });
});
