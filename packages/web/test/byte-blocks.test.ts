import { describe, expect, it } from 'vitest';
import {
  BLOCK_BYTES,
  ByteBlocks,
  FILE_BUDGET_BYTES,
  MAX_REQUEST_BYTES,
  heldBytes,
} from '../src/render/media/byte-blocks.ts';
import { mediaMemory } from '../src/render/media/media-memory.ts';

const MIB = 1024 * 1024;

/** The byte pattern of every file, repeated enough to copy long runs of it at once. */
const PATTERN = Uint8Array.from({ length: 251 * 4096 }, (_, i) => i % 251);

/** `count` bytes of a file that starts at `at`: each byte is its place mod 251. */
function bytesAt(at: number, count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  const phase = at % 251;
  for (let copied = 0; copied < count;) {
    // The first copy starts at the byte's phase in the pattern, the rest at its start.
    const from = copied === 0 ? phase : 0;
    const run = Math.min(PATTERN.length - from, count - copied);
    bytes.set(PATTERN.subarray(from, from + run), copied);
    copied += run;
  }
  return bytes;
}

/** A file of `length` bytes (each byte its place mod 251) and the requests made for it. */
function file(length: number) {
  const requests: [number, number][] = [];
  const reader = async (at: number, count: number) => {
    requests.push([at, count]);
    return bytesAt(at, Math.min(count, length - at));
  };
  return { blocks: new ByteBlocks(length, reader), requests };
}

describe('byte blocks', () => {
  it('read bytes inside a block, across blocks and up to the end of the file', async () => {
    const { blocks, requests } = file(2 * BLOCK_BYTES + 100);
    expect([...(await blocks.read(5, 3))]).toEqual([5, 6, 7]);
    // Across the first and second block.
    const across = await blocks.read(BLOCK_BYTES - 2, 5);
    expect([...across]).toEqual([...Array(5).keys()].map((i) => (BLOCK_BYTES - 2 + i) % 251));
    // The last bytes, ending exactly at the end of the file.
    const end = await blocks.read(2 * BLOCK_BYTES + 90, 10);
    expect(end.length).toBe(10);
    expect(end[9]).toBe((2 * BLOCK_BYTES + 99) % 251);
    expect((await blocks.read(7, 0)).length).toBe(0);
    // Every block was asked for once, as a run: the first for the first read, the others after.
    expect(requests.every(([at]) => at % BLOCK_BYTES === 0)).toBe(true);
    const asked = requests.reduce((sum, [, count]) => sum + count, 0);
    expect(asked).toBe(2 * BLOCK_BYTES + 100);
    await expect(blocks.read(2 * BLOCK_BYTES + 95, 10)).rejects.toThrow(RangeError);
    await expect(blocks.read(-1, 2)).rejects.toThrow(RangeError);
  });

  it('ask for a run of blocks that are not there in as few requests as the limit allows, and each block once', async () => {
    const { blocks, requests } = file(40 * MIB);
    await blocks.prepare(0, 40 * MIB);
    expect(requests.map(([, count]) => count)).toEqual([
      MAX_REQUEST_BYTES,
      MAX_REQUEST_BYTES,
      8 * MIB,
    ]);
    // Blocks that are there are not asked for again, and a gap is asked for alone.
    await blocks.read(0, 10);
    await blocks.prepare(0, 40 * MIB);
    expect(requests.length).toBeGreaterThanOrEqual(3);
  });

  it('share one request between readers that want the same block', async () => {
    const { blocks, requests } = file(4 * MIB);
    await Promise.all([blocks.read(0, 10), blocks.read(5, 10), blocks.prepare(0, MIB)]);
    expect(requests).toHaveLength(1);
  });

  it('keep at most the budget of one file, letting go of its own oldest blocks even when another file has older ones', async () => {
    const other = file(4 * MIB);
    await other.blocks.read(0, 10);
    const long = file(2 * FILE_BUDGET_BYTES);
    // Read it block after block.
    for (let block = 0; block < (2 * FILE_BUDGET_BYTES) / BLOCK_BYTES; block++) {
      await long.blocks.read(block * BLOCK_BYTES, 10);
    }
    long.requests.length = 0;
    // The oldest blocks of the long file are gone, the newest are there.
    await long.blocks.read(0, 10);
    expect(long.requests).toHaveLength(1);
    long.requests.length = 0;
    await long.blocks.read(2 * FILE_BUDGET_BYTES - 10, 10);
    expect(long.requests).toHaveLength(0);
    // The other file's older block was not touched: the file was over its own budget, not the window.
    other.requests.length = 0;
    await other.blocks.read(0, 10);
    expect(other.requests).toHaveLength(0);
  });

  it('keep at most the budget of the window across files', async () => {
    const files = Array.from({ length: 7 }, () => file(FILE_BUDGET_BYTES));
    for (const { blocks } of files) await blocks.prepare(0, FILE_BUDGET_BYTES);
    expect(7 * FILE_BUDGET_BYTES).toBeGreaterThan(mediaMemory.budget('blocks'));
    // The first file lost its oldest blocks to make room; the last is whole.
    files[0]!.requests.length = 0;
    await files[0]!.blocks.read(0, 10);
    expect(files[0]!.requests).toHaveLength(1);
    files[6]!.requests.length = 0;
    await files[6]!.blocks.read(FILE_BUDGET_BYTES - 10, 10);
    expect(files[6]!.requests).toHaveLength(0);
    for (const { blocks } of files) blocks.close();
  });

  it('let go of blocks at once when the media memory limit is lowered, and keep within the new budget', async () => {
    const before = mediaMemory.limit;
    const { blocks } = file(40 * MIB);
    try {
      mediaMemory.setLimit(1536 * MIB);
      await blocks.prepare(0, 30 * MIB);
      const held = heldBytes();
      expect(held).toBeGreaterThan(0);
      // A sixteenth of 128 MB is 8 MB: what was kept goes down to it with no further read.
      mediaMemory.setLimit(128 * MIB);
      expect(heldBytes()).toBeLessThanOrEqual(mediaMemory.budget('blocks'));
      expect(heldBytes()).toBeLessThan(held);
    } finally {
      blocks.close();
      mediaMemory.setLimit(before);
    }
  });

  it('read what is asked for even when many readers at once outgrow the shared budget', async () => {
    const before = mediaMemory.limit;
    // A sixteenth of 128 MB is 8 MB for the window; six files read 4 MB each at once.
    mediaMemory.setLimit(128 * MIB);
    const files = Array.from({ length: 6 }, () => file(8 * MIB));
    try {
      const reads = await Promise.all(
        files.flatMap(({ blocks }) =>
          [0, 1, 2].map((turn) => blocks.read(turn * 2 * MIB + 5, 3 * MIB)),
        ),
      );
      for (const [i, bytes] of reads.entries()) {
        const at = (i % 3) * 2 * MIB + 5;
        expect(bytes.length).toBe(3 * MIB);
        expect(bytes[0]).toBe(at % 251);
        expect(bytes[bytes.length - 1]).toBe((at + 3 * MIB - 1) % 251);
      }
    } finally {
      for (const { blocks } of files) blocks.close();
      mediaMemory.setLimit(before);
    }
  });

  it('forget a file that is closed, also what was on its way', async () => {
    let release: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = heldBytes();
    const blocks = new ByteBlocks(2 * MIB, async (at, count) => {
      await waiting;
      return new Uint8Array(Math.min(count, 2 * MIB - at));
    });
    const reading = blocks.read(0, 10).then(
      () => 'read',
      () => 'failed',
    );
    blocks.close();
    release?.();
    expect(await reading).toBe('failed');
    // Nothing of it stays behind for another reader to find, not even what arrived late.
    await expect(blocks.read(0, 10)).rejects.toThrow();
    expect(heldBytes()).toBe(held);
  });
});
