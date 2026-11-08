/** Which projects the search box keeps, and the play a project opens. */
import { describe, expect, it } from 'vitest';
import type { ProjectMeta, ProjectSummary } from '@ord/core';
import type { IndexedDifficulty, IndexedReplay, IndexedSet } from '../src/library/library-index.ts';
import { matchingProjects, playOfProject } from '../src/shell/projects-model.ts';
import { projectPlay } from '../src/studio/project.ts';

const HASH = 'ab'.repeat(16);

/** A project of the replay `HASH` (or of `plays`), with the facts the list shows. */
function summary(
  over: Partial<ProjectSummary> = {},
  meta: Partial<ProjectMeta> | null = {},
): ProjectSummary {
  return {
    id: 'aaaaaaaaaaaa',
    meta:
      meta === null
        ? null
        : {
            name: 'Artist - Song [Hard]',
            plays: [{ kind: 'replay', hash: HASH }],
            title: 'Artist - Song [Hard]',
            subtitle: 'Replay by Someone',
            beatmapMd5: null,
            durationMs: 1000,
            mediaCount: 0,
            createdAt: 0,
            ...meta,
          },
    modifiedAt: 0,
    bytes: 10,
    damaged: false,
    ...over,
  };
}

describe('the plays of projects', () => {
  const hash = 'ab'.repeat(16);
  const md5 = 'cd'.repeat(16);

  it('are named by the play they were made for, in every source alike', () => {
    for (const source of ['imported', 'stable', 'lazer']) {
      expect(projectPlay.replay(`${source}:${hash}`)).toEqual({ kind: 'replay', hash });
    }
    expect(projectPlay.auto(md5)).toEqual({ kind: 'auto', md5 });
  });

  it('are not made for a replay whose id is not a file hash', () => {
    expect(() => projectPlay.replay('imported:abc')).toThrow();
    expect(() => projectPlay.replay('nonsense')).toThrow();
  });
});

describe('the search of the projects tab', () => {
  const projects = [
    summary({ id: '1'.repeat(12) }, { title: 'Camellia - Ghoul [Insane]', name: 'Ghoul final' }),
    summary(
      { id: '2'.repeat(12) },
      { title: 'Eclair - Cafe [Hard]', name: 'Cafe', subtitle: 'Auto' },
    ),
    summary({ id: '3'.repeat(12), damaged: true }, null),
  ];

  it('keeps the projects that hold every word, in the name, the title or whose play it is', () => {
    expect(matchingProjects(projects, '')).toHaveLength(3);
    expect(matchingProjects(projects, '  ')).toHaveLength(3);
    expect(matchingProjects(projects, 'ghoul').map((p) => p.id)).toEqual(['1'.repeat(12)]);
    expect(matchingProjects(projects, 'final').map((p) => p.id)).toEqual(['1'.repeat(12)]);
    expect(matchingProjects(projects, 'auto cafe').map((p) => p.id)).toEqual(['2'.repeat(12)]);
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

  it('is the replay and its difficulty, or the difficulty alone for Auto, by the version’s own id', () => {
    const id = 'bbbbbbbbbbbb';
    expect(playOfProject(summary({ id }), index)).toEqual({ difficulty, replay, id });
    // Whichever source lists the replay: the play is the same.
    expect(
      playOfProject(summary({ id }), {
        ...index,
        replays: [{ ...replay, id: `lazer:${hash}`, info: {} } as unknown as IndexedReplay],
      }),
    ).toMatchObject({ difficulty });
    expect(playOfProject(summary({ id }, { plays: [projectPlay.auto(md5)] }), index)).toEqual({
      difficulty,
      replay: null,
      id,
    });
  });

  it('is missing when the replay, its beatmap or the difficulty is not in the library', () => {
    const replayOf = (hex: string) => ({ plays: [{ kind: 'replay' as const, hash: hex }] });
    expect(playOfProject(summary({}, replayOf('11'.repeat(16))), index)).toBe('missing');
    expect(playOfProject(summary({}, replayOf('ef'.repeat(16))), index)).toBe('missing');
    expect(playOfProject(summary({}, { plays: [projectPlay.auto('22'.repeat(16))] }), index)).toBe(
      'missing',
    );
    expect(
      playOfProject(summary({}, { plays: [projectPlay.auto(md5)] }), { sets: [], replays: [] }),
    ).toBe('missing');
  });

  it('is damaged for a file that cannot be read', () => {
    expect(playOfProject(summary({ damaged: true }, null), index)).toBe('damaged');
    expect(playOfProject(summary({ damaged: true }), index)).toBe('damaged');
  });
});
