import { describe, expect, it } from 'vitest';
import { beatmapSetFileUrl } from '../src/library/files.ts';
import type { IndexedDifficulty, IndexedSet } from '../src/library/library-index.ts';
import { difficultyBackgroundUrl } from '../src/shell/lists/set-list.ts';

/** A set's difficulties with only the backgrounds these tests read. */
function setWith(backgrounds: (string | null)[]): IndexedSet {
  const difficulties = backgrounds.map(
    (background) => ({ info: { background } }) as unknown as IndexedDifficulty,
  );
  return { id: 'imported:1', difficulties } as unknown as IndexedSet;
}

describe('the background of a difficulty', () => {
  it('is its own, else its set’s, else none', () => {
    const set = setWith([null, 'bg.jpg', 'other.png']);
    const [bare, own] = set.difficulties;
    expect(difficultyBackgroundUrl(set, own!)).toBe(beatmapSetFileUrl(set.id, 'bg.jpg'));
    expect(difficultyBackgroundUrl(set, bare!)).toBe(beatmapSetFileUrl(set.id, 'bg.jpg'));
    const plain = setWith([null]);
    expect(difficultyBackgroundUrl(plain, plain.difficulties[0]!)).toBeNull();
  });
});
