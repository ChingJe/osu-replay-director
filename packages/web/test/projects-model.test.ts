/** Which projects the search box keeps, and the play a project opens. */
import { describe, expect, it } from 'vitest';
import { parseProjectKey } from '@ord/core';
import type { ProjectSummary } from '@ord/core';
import type { IndexedDifficulty, IndexedReplay, IndexedSet } from '../src/library/library-index.ts';
import { matchingProjects, playOfProject } from '../src/shell/projects-model.ts';
import { projectKey } from '../src/studio/project.ts';

function summary(over: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'a'.repeat(32),
    key: `replay:${'ab'.repeat(16)}`,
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
  const hash = 'ab'.repeat(16);
  const md5 = 'cd'.repeat(16);

  it('name the play they were made for, in every source alike, and come back from it', () => {
    for (const source of ['imported', 'stable', 'lazer']) {
      expect(projectKey.replay(`${source}:${hash}`)).toBe(`replay:${hash}`);
    }
    expect(parseProjectKey(`replay:${hash}`)).toEqual({ kind: 'replay', hash, copy: null });
    expect(parseProjectKey(projectKey.auto(md5))).toEqual({ kind: 'auto', md5, copy: null });
    expect(parseProjectKey(`auto:${md5}~2`)).toEqual({ kind: 'auto', md5, copy: '2' });
    for (const key of ['', 'replay:', `auto:${md5}~`, `auto:${md5}x`, `other:${md5}`, 'auto:abc']) {
      expect(parseProjectKey(key), key).toBeNull();
    }
  });

  it('are not made for a replay whose id is not a file hash', () => {
    expect(() => projectKey.replay('imported:abc')).toThrow();
    expect(() => projectKey.replay('nonsense')).toThrow();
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
  const hash = 'ab'.repeat(16);
  const md5 = 'cd'.repeat(16);
  const difficulty = { info: { filename: 'Song [Hard].osu', md5 } } as unknown as IndexedDifficulty;
  const set = { id: 'imported:set1', difficulties: [difficulty] } as unknown as IndexedSet;
  const replay = {
    id: `stable:${hash}`,
    info: { alsoIn: [`imported:${hash}`] },
    difficulty,
  } as unknown as IndexedReplay;
  const orphan = {
    id: `imported:${'ef'.repeat(16)}`,
    info: {},
    difficulty: null,
  } as unknown as IndexedReplay;
  const index = { sets: [set], replays: [replay, orphan] };

  it('is the replay and its difficulty, or the difficulty alone for Auto', () => {
    const key = `replay:${hash}`;
    expect(playOfProject(summary({ key }), index)).toEqual({ difficulty, replay, key });
    // Whichever source lists the replay: the key is the same.
    expect(
      playOfProject(summary({ key }), {
        ...index,
        replays: [{ ...replay, id: `lazer:${hash}`, info: {} } as unknown as IndexedReplay],
      }),
    ).toMatchObject({ difficulty });
    const auto = projectKey.auto(md5);
    expect(playOfProject(summary({ key: auto }), index)).toEqual({
      difficulty,
      replay: null,
      key: auto,
    });
    // A copy opens by its own key.
    expect(playOfProject(summary({ key: `${auto}~2` }), index)).toMatchObject({ key: `${auto}~2` });
  });

  it('is missing when the replay, its beatmap or the difficulty is not in the library', () => {
    expect(playOfProject(summary({ key: `replay:${'11'.repeat(16)}` }), index)).toBe('missing');
    expect(playOfProject(summary({ key: `replay:${'ef'.repeat(16)}` }), index)).toBe('missing');
    expect(playOfProject(summary({ key: projectKey.auto('22'.repeat(16)) }), index)).toBe(
      'missing',
    );
    expect(playOfProject(summary({ key: projectKey.auto(md5) }), { sets: [], replays: [] })).toBe(
      'missing',
    );
  });

  it('is damaged for a file that cannot be read', () => {
    expect(playOfProject(summary({ key: null, damaged: true }), index)).toBe('damaged');
    expect(playOfProject(summary({ damaged: true }), index)).toBe('damaged');
  });
});
