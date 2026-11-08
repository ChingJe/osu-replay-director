/** What can be ticked to be packed, and why not. */
import { describe, expect, it } from 'vitest';
import { beatmapSetBlock, packBlocks, replayBlock } from '../src/assets/pack-model.ts';

const MB = 1024 * 1024;
const file = (sha256: string, mb: number) => ({ sha256, bytes: mb * MB });

describe('the files that can be ticked', () => {
  it('are all but those over the limit of one file', () => {
    const blocks = packBlocks([file('a', 10), file('b', 301)], new Set(['a']));
    expect(blocks.has('a')).toBe(false);
    expect(blocks.get('b')).toMatch(/300 MB/);
  });

  it('stop at the total: what would pass 1 GB cannot be ticked until something else is unticked', () => {
    const files = [file('a', 300), file('b', 300), file('c', 300), file('d', 200)];
    const full = packBlocks(files, new Set(['a', 'b', 'c']));
    expect(full.get('d')).toMatch(/1 GB/);
    const room = packBlocks(files, new Set(['a', 'b']));
    expect(room.get('d')).toBeNull();
    expect(room.get('c')).toBeNull();
  });

  it('are those a replay and a beatmap set within their own limits', () => {
    expect(replayBlock(30 * MB)).toBeNull();
    expect(replayBlock(33 * MB)).toMatch(/32 MB/);
    expect(beatmapSetBlock(1000 * MB)).toBeNull();
    expect(beatmapSetBlock(1025 * MB)).toMatch(/1 GB/);
  });
});
