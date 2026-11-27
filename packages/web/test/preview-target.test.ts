/** Which beatmap the library's song preview follows, on each tab. */
import { describe, expect, it } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import type { IndexedDifficulty, IndexedReplay, IndexedSet } from '../src/library/library-index.ts';
import { previewDifficulty, previewOf } from '../src/shell/detail/preview-target.ts';
import type { Selected } from '../src/shell/detail/preview-target.ts';
import { projectPlay } from '../src/project/project.ts';

const HASH = 'ab'.repeat(16);
const MD5 = 'cd'.repeat(16);
const MD5_OTHER = 'ef'.repeat(16);

const difficulty = (md5: string, audio: string | null, previewTime = 1500): IndexedDifficulty =>
  ({ setId: 'imported:s1', info: { md5, audio, previewTime } }) as unknown as IndexedDifficulty;
const hard = difficulty(MD5, 'song.mp3');
const easy = difficulty(MD5_OTHER, 'other.mp3');
const set = { id: 'imported:s1', difficulties: [hard, easy] } as unknown as IndexedSet;
const replay = { id: `stable:${HASH}`, info: {}, difficulty: hard } as unknown as IndexedReplay;
const orphanReplay = { id: 'stable:x', info: {}, difficulty: null } as unknown as IndexedReplay;
const index = { sets: [set], replays: [replay] };

const project = (plays: unknown[]) =>
  ({
    id: 'aaaaaaaaaaaa',
    meta: { plays },
    modifiedAt: 0,
    bytes: 1,
    damaged: false,
  }) as unknown as ProjectSummary;

const base: Selected = { tab: 'beatmaps', difficulty: easy, replay: null, project: null, index };

describe('the beatmap the preview follows', () => {
  it('is the selected difficulty on the beatmaps tab, whatever else is selected', () => {
    expect(previewDifficulty({ ...base, replay, project: project([projectPlay.auto(MD5)]) })).toBe(
      easy,
    );
  });

  it('is the selected replay’s difficulty on the replays tab', () => {
    expect(previewDifficulty({ ...base, tab: 'replays', replay })).toBe(hard);
  });

  it('is the selected project’s difficulty on the projects tab, for a replay and for Auto', () => {
    const forReplay = project([{ kind: 'replay', hash: HASH }]);
    expect(previewDifficulty({ ...base, tab: 'projects', project: forReplay })).toBe(hard);
    expect(
      previewDifficulty({
        ...base,
        tab: 'projects',
        project: project([projectPlay.auto(MD5_OTHER)]),
      }),
    ).toBe(easy);
  });

  it('is nothing when the item is not selected or its beatmap is not in the library', () => {
    expect(previewDifficulty({ ...base, tab: 'replays' })).toBeNull();
    expect(previewDifficulty({ ...base, tab: 'replays', replay: orphanReplay })).toBeNull();
    expect(previewDifficulty({ ...base, tab: 'projects' })).toBeNull();
    expect(
      previewDifficulty({
        ...base,
        tab: 'projects',
        project: project([projectPlay.auto('11'.repeat(16))]),
      }),
    ).toBeNull();
    expect(
      previewDifficulty({ ...base, tab: 'projects', project: { ...project([]), damaged: true } }),
    ).toBeNull();
  });
});

describe('the song to stream', () => {
  it('is the difficulty’s audio file and preview point; the same for two difficulties of one song', () => {
    const shared = difficulty('99'.repeat(16), 'song.mp3');
    expect(previewOf(hard)?.url).toBe(previewOf(shared)?.url);
    expect(previewOf(hard)?.previewTime).toBe(1500);
  });

  it('is nothing without audio', () => {
    expect(previewOf(difficulty(MD5, null))).toBeNull();
    expect(previewOf(null)).toBeNull();
  });
});
