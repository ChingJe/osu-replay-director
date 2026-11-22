/**
 * The bytes of the files of the asset folder, read a part at a time: `ord://asset/<key>` answers
 * byte ranges, and a window reads the parts it uses in blocks of {@link BLOCK_BYTES}, keeping
 * the most recently used ones within a budget for each file and for the whole window (the blocks'
 * share of the media memory limit). A run of
 * blocks that are not there yet is asked for in one request (up to {@link MAX_REQUEST_BYTES}).
 */

import { mediaMemory } from './media-memory.ts';

/** The size of a block, bytes. */
export const BLOCK_BYTES = 1024 * 1024;

/** The most bytes of blocks kept for one file. */
export const FILE_BUDGET_BYTES = 32 * 1024 * 1024;

/** The most bytes asked for in one request. */
export const MAX_REQUEST_BYTES = 16 * 1024 * 1024;

/** Reads `count` bytes of a file from `at`; resolves to fewer at the end of the file. */
export type RangeReader = (at: number, count: number) => Promise<Uint8Array>;

/** The blocks of the window, the least recently used first. */
const window = new Map<string, { owner: ByteBlocks; block: number; bytes: Uint8Array }>();
let windowBytes = 0;

let nextOwner = 0;

/** The most bytes of blocks kept for the window, all files together. */
function windowBudget(): number {
  return mediaMemory.budget('blocks');
}

/**
 * The bytes of blocks the window holds now, all files together.
 * @internal Tests check that a closed file leaves none behind.
 */
export function heldBytes(): number {
  return windowBytes;
}

export class ByteBlocks {
  private readonly id = nextOwner++;
  private readonly length: number;
  private readonly reader: RangeReader;
  /** The bytes of this file kept. */
  private kept = 0;
  private closed = false;
  /** Blocks being fetched, by block. */
  private readonly fetching = new Map<number, Promise<void>>();

  constructor(length: number, reader: RangeReader) {
    this.length = length;
    this.reader = reader;
  }

  /** Lets go of the least recently used blocks of any file while the window is over its budget (it was lowered). */
  static trimWindow(): void {
    const budget = windowBudget();
    for (const [key, entry] of window) {
      if (windowBytes <= budget) break;
      window.delete(key);
      entry.owner.kept -= entry.bytes.length;
      windowBytes -= entry.bytes.length;
    }
  }

  private key(block: number): string {
    return `${this.id}:${block}`;
  }

  private get(block: number): Uint8Array | undefined {
    const key = this.key(block);
    const entry = window.get(key);
    if (entry === undefined) return undefined;
    window.delete(key);
    window.set(key, entry);
    return entry.bytes;
  }

  private put(block: number, bytes: Uint8Array): void {
    // Blocks that arrive after the file was closed are nobody's.
    if (this.closed) return;
    window.set(this.key(block), { owner: this, block, bytes });
    this.kept += bytes.length;
    windowBytes += bytes.length;
    // Over the file's budget: its own least recently used blocks go, whoever else's come before them.
    this.evict(
      (entry) => entry.owner === this,
      () => this.kept > Math.min(FILE_BUDGET_BYTES, windowBudget()),
      block,
    );
    // Over the window's: the least recently used of any file.
    this.evict(
      () => true,
      () => windowBytes > windowBudget(),
      block,
    );
  }

  /** Lets go of the least recently used blocks that `eligible` says, while `over`, but not `keep` of this file. */
  private evict(
    eligible: (entry: { owner: ByteBlocks }) => boolean,
    over: () => boolean,
    keep: number,
  ): void {
    for (const [key, entry] of window) {
      if (!over()) break;
      if (!eligible(entry) || key === this.key(keep)) continue;
      window.delete(key);
      entry.owner.kept -= entry.bytes.length;
      windowBytes -= entry.bytes.length;
    }
  }

  /** Forgets every block of the file (it is closed). */
  close(): void {
    this.closed = true;
    for (const [key, entry] of window) {
      if (entry.owner !== this) continue;
      window.delete(key);
      windowBytes -= entry.bytes.length;
    }
    this.kept = 0;
  }

  /** Fetches the blocks `first` to `last` (inclusive) in one request. */
  private async fetchRun(first: number, last: number): Promise<void> {
    const start = first * BLOCK_BYTES;
    const end = Math.min(this.length, (last + 1) * BLOCK_BYTES);
    const bytes = await this.reader(start, end - start);
    if (bytes.length < end - start) throw new Error('The file is shorter than it was.');
    for (let block = first; block <= last; block++) {
      const from = (block - first) * BLOCK_BYTES;
      this.put(block, bytes.subarray(from, Math.min(bytes.length, from + BLOCK_BYTES)).slice());
    }
  }

  /** Makes sure the blocks holding `count` bytes from `at` are kept; resolves when they are. */
  async prepare(at: number, count: number): Promise<void> {
    if (count <= 0) return;
    const first = Math.floor(at / BLOCK_BYTES);
    const last = Math.min(
      Math.floor((at + count - 1) / BLOCK_BYTES),
      Math.floor((this.length - 1) / BLOCK_BYTES),
    );
    const waits: Promise<void>[] = [];
    const maxBlocks = MAX_REQUEST_BYTES / BLOCK_BYTES;
    for (let block = first; block <= last;) {
      const pending = this.fetching.get(block);
      if (this.get(block) !== undefined) {
        block++;
        continue;
      }
      if (pending !== undefined) {
        waits.push(pending);
        block++;
        continue;
      }
      // A run of blocks that are neither kept nor on their way.
      let end = block;
      while (
        end + 1 <= last &&
        end + 1 - block < maxBlocks &&
        this.get(end + 1) === undefined &&
        !this.fetching.has(end + 1)
      ) {
        end++;
      }
      // The run's own first block: `block` moves on before the request ends.
      const from = block;
      const run = this.fetchRun(from, end).finally(() => {
        for (let b = from; b <= end; b++) this.fetching.delete(b);
      });
      for (let b = from; b <= end; b++) this.fetching.set(b, run);
      waits.push(run);
      block = end + 1;
    }
    await Promise.all(waits);
  }

  /** `count` bytes from `at`, read (a copy when they cross blocks, else a view of the block); the blocks stay kept. */
  async read(at: number, count: number): Promise<Uint8Array> {
    if (at < 0 || count < 0 || at + count > this.length)
      throw new RangeError('Reading past the end of the file.');
    for (let tries = 0; ; tries++) {
      await this.prepare(at, count);
      const out = this.assemble(at, count);
      if (out !== null) return out;
      // A block was let go between preparing and reading (another reader's): ask again, and
      // when the budget is too small for the readers at once, read the bytes without keeping them.
      if (tries > 3) {
        if (this.closed) throw new Error('The file was closed.');
        const bytes = await this.reader(at, count);
        if (bytes.length < count) throw new Error('The file is shorter than it was.');
        return bytes;
      }
    }
  }

  private assemble(at: number, count: number): Uint8Array | null {
    if (count === 0) return new Uint8Array(0);
    const first = Math.floor(at / BLOCK_BYTES);
    const last = Math.floor((at + count - 1) / BLOCK_BYTES);
    if (first === last) {
      const block = this.get(first);
      if (block === undefined) return null;
      const from = at - first * BLOCK_BYTES;
      return block.subarray(from, from + count);
    }
    const out = new Uint8Array(count);
    for (let block = first; block <= last; block++) {
      const bytes = this.get(block);
      if (bytes === undefined) return null;
      const blockAt = block * BLOCK_BYTES;
      const from = Math.max(at, blockAt);
      const to = Math.min(at + count, blockAt + bytes.length);
      out.set(bytes.subarray(from - blockAt, to - blockAt), from - at);
    }
    return out;
  }
}

mediaMemory.onChange(() => ByteBlocks.trimWindow());
