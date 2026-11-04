/** Which projects the search box keeps, and the play a project opens. */
import { describe, expect, it } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import type { IndexedDifficulty, IndexedReplay, IndexedSet } from '../src/library/library-index.ts';
import { matchingProjects, playOfProject } from '../src/shell/projects-model.ts';
import { parseProjectKey, projectKey } from '../src/studio/project.ts';

function summary(over: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'a'.repeat(32),
    key: 'replay:imported:r1',
    kind: 'replay',
    title: 'Artist - Song [Hard]',
    subtitle: 'Replay by Someone',
    beatmapMd5: null,
    modifiedAt: 0,
    bytes: 10,
    damaged: false,
    ...over,
  };
}

describe('the project keys', () => {
  it('name the play they were made for, and come back from it', () => {
    expect(parseProjectKey(projectKey.replay('imported:abc'))).toEqual({
      kind: 'replay',
      replayId: 'imported:abc',
    });
    expect(parseProjectKey(projectKey.auto('stable:123 Song', 'A - B [Easy].osu'))).toEqual({
      kind: 'auto',
      setId: 'stable:123 Song',
      filename: 'A - B [Easy].osu',
    });
    for (const key of ['', 'replay:', 'auto:x', 'auto:/f.osu', 'other:1']) {
      expect(parseProjectKey(key), key).toBeNull();
    }
  });
});

describe('the search of the projects tab', () => {
  const projects = [
    summary({ id: '1'.repeat(32), title: 'Camellia - Ghoul [Insane]' }),
    summary({ id: '2'.repeat(32), title: 'Eclair - Cafe [Hard]', subtitle: 'Auto' }),
  ];

  it('keeps the projects that hold every word, in the title or whose play it is', () => {
    expect(matchingProjects(projects, '')).toHaveLength(2);
    expect(matchingProjects(projects, '  ')).toHaveLength(2);
    expect(matchingProjects(projects, 'ghoul').map((p) => p.id)).toEqual(['1'.repeat(32)]);
    expect(matchingProjects(projects, 'auto cafe').map((p) => p.id)).toEqual(['2'.repeat(32)]);
    expect(matchingProjects(projects, 'ghoul cafe')).toEqual([]);
    expect(matchingProjects(projects, 'INSANE')).toHaveLength(1);
  });
});

describe('the play a project opens', () => {
  const difficulty = { info: { filename: 'Song [Hard].osu' } } as unknown as IndexedDifficulty;
  const set = { id: 'imported:set1', difficulties: [difficulty] } as unknown as IndexedSet;
  const replay = { id: 'imported:r1', difficulty } as unknown as IndexedReplay;
  const orphan = { id: 'imported:r2', difficulty: null } as unknown as IndexedReplay;
  const index = { sets: [set], replays: [replay, orphan] };

  it('is the replay and its difficulty, or the difficulty alone for Auto', () => {
    expect(playOfProject(summary({ key: 'replay:imported:r1' }), index)).toEqual({
      difficulty,
      replay,
    });
    expect(
      playOfProject(summary({ key: projectKey.auto('imported:set1', 'Song [Hard].osu') }), index),
    ).toEqual({ difficulty, replay: null });
  });

  it('is missing when the replay, its beatmap or the difficulty is not in the library', () => {
    expect(playOfProject(summary({ key: 'replay:imported:none' }), index)).toBe('missing');
    expect(playOfProject(summary({ key: 'replay:imported:r2' }), index)).toBe('missing');
    expect(playOfProject(summary({ key: projectKey.auto('imported:other', 'x.osu') }), index)).toBe(
      'missing',
    );
    expect(
      playOfProject(summary({ key: projectKey.auto('imported:set1', 'Other.osu') }), index),
    ).toBe('missing');
  });

  it('is damaged for a file that cannot be read', () => {
    expect(playOfProject(summary({ key: null, damaged: true }), index)).toBe('damaged');
    expect(playOfProject(summary({ damaged: true }), index)).toBe('damaged');
  });
});
