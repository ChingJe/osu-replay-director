/** Which projects the search box keeps, and the play a project opens. */
import { describe, expect, it } from 'vitest';
import type { ProjectMeta, ProjectSummary } from '@ord/core';
import type {
  IndexedDifficulty,
  IndexedReplay,
  IndexedSet,
  LibraryIndex,
} from '../src/library/library-index.ts';
import {
  groupProjects,
  matchingProjects,
  playOfProject,
  replaysOfProject,
  versionTag,
  whyMissing,
  whyUnreadable,
} from '../src/shell/projects/projects-model.ts';
import { projectPlay } from '../src/project/project.ts';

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

  it('finds a project of two plays by either player', () => {
    const other = { kind: 'replay', hash: 'cd'.repeat(16) } as const;
    const both = summary(
      { id: '4'.repeat(12) },
      { plays: [{ kind: 'replay', hash: HASH }, other], players: ['Someone', 'Marlowick'] },
    );
    expect(matchingProjects([...projects, both], 'marlowick')).toEqual([both]);
    expect(matchingProjects([...projects, both], 'someone marlowick')).toEqual([both]);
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

  it('is missing when a replay besides the first is not in the library, told by whose it is', () => {
    const other = '12'.repeat(16);
    const both = summary(
      {},
      {
        plays: [
          { kind: 'replay', hash },
          { kind: 'replay', hash: other },
        ],
        players: ['First Player', 'Second Player'],
      },
    );
    const { replays } = index;
    const found = { ...index, replays: [...replays, { ...replays[0]!, id: `lazer:${other}` }] };
    const told = (player: string) =>
      `The replay of ${player} is not in the library. Import it, then open the project again.`;
    expect(playOfProject(both, index)).toBe('missing');
    expect(whyMissing(both, index)).toBe(told('Second Player'));
    expect(playOfProject(both, found)).toMatchObject({ difficulty, replay: replays[0] });
    const listed = { ...replays[0]!, id: `lazer:${other}`, info: {} } as unknown as IndexedReplay;
    const onlyOther: Pick<LibraryIndex, 'sets' | 'replays'> = { ...index, replays: [listed] };
    expect(playOfProject(both, onlyOther)).toBe('missing');
    expect(whyMissing(both, onlyOther)).toBe(told('First Player'));
    expect(whyMissing(summary({}), { replays: [] })).toMatch(/^The beatmap \(or replay\)/);
  });

  it('is damaged for a file that cannot be read', () => {
    expect(playOfProject(summary({ damaged: true }, null), index)).toBe('damaged');
    expect(playOfProject(summary({ damaged: true }), index)).toBe('damaged');
  });
});

describe('the projects grouped by play', () => {
  const other = 'cd'.repeat(16);
  const version = (id: string, name: string, modifiedAt: number, hash = HASH, title = 'Song') =>
    summary(
      { id, modifiedAt },
      { name, title, subtitle: 'Replay by Someone', plays: [{ kind: 'replay', hash }] },
    );
  const projects = [
    version('a'.repeat(12), 'Cut', 100),
    version('b'.repeat(12), 'Other song', 300, other, 'Another'),
    version('c'.repeat(12), 'Highlights', 200),
    version('d'.repeat(12), 'Final', 50),
    summary({ id: 'e'.repeat(12), damaged: true, modifiedAt: 999 }, null),
    summary(
      { id: 'f'.repeat(12), modifiedAt: 400 },
      { name: 'Auto cut', title: 'Third', plays: [{ kind: 'auto', md5: other }] },
    ),
  ];
  const ids = (list: readonly { id: string }[]) => list.map((entry) => entry.id[0]);

  it('puts the versions of a play together, the play saved last first, each play’s newest version first', () => {
    const { groups, unreadable } = groupProjects(projects, '');
    expect(groups.map((group) => ids(group.versions))).toEqual([['f'], ['b'], ['c', 'a', 'd']]);
    expect(groups.map((group) => group.key)).toEqual([
      `auto:${other}`,
      `replay:${other}`,
      `replay:${HASH}`,
    ]);
    expect(ids(unreadable)).toEqual(['e']);
    // The same whatever the order the library lists them in.
    expect(
      groupProjects([...projects].reverse(), '').groups.map((group) => ids(group.versions)),
    ).toEqual([['f'], ['b'], ['c', 'a', 'd']]);
  });

  it('puts a project in the group of the first of its plays only', () => {
    const second = { kind: 'auto' as const, md5: other };
    const two = summary(
      { id: 'g'.repeat(12), modifiedAt: 500 },
      { name: 'Both', title: 'Song', plays: [{ kind: 'replay', hash: HASH }, second] },
    );
    const { groups } = groupProjects([...projects, two], '');
    const of = (key: string) => ids(groups.find((group) => group.key === key)!.versions);
    expect(of(`replay:${HASH}`)).toEqual(['g', 'c', 'a', 'd']);
    expect(of(`auto:${other}`)).toEqual(['f']);
  });

  it('opens a version with another play from the group only when the play has none of its own', () => {
    const plays = [HASH, '12'.repeat(16)].map((at) => ({ kind: 'replay' as const, hash: at }));
    const both = (id: string, modifiedAt: number, shape?: 'vertical') =>
      summary(
        { id: id.repeat(12), modifiedAt, ...(shape && { shape }) },
        { plays, players: ['One', 'Two'] },
      );
    const pair = [both('1', 900, 'vertical'), both('2', 800)];
    const opened = (list: readonly ProjectSummary[]) =>
      groupProjects(list, '').groups.find(({ key }) => key === `replay:${HASH}`)!.opens.id[0];
    expect(opened([...projects, ...pair])).toBe('c');
    expect(opened(pair)).toBe('2');
    expect(opened(pair.slice(0, 1))).toBe('1');
  });

  it('lists the versions the search keeps, a play with none is not listed, and the latest stays the latest', () => {
    const found = groupProjects(projects, 'cut');
    expect(found.groups.map((group) => ids(group.shown))).toEqual([['f'], ['a']]);
    // The play still opens its newest version, which the search does not show.
    expect(ids(found.groups[1]!.versions)).toEqual(['c', 'a', 'd']);
    expect(found.unreadable).toEqual([]);
    expect(groupProjects(projects, 'song').groups.map((group) => group.key)).toEqual([
      `replay:${other}`,
      `replay:${HASH}`,
    ]);
    expect(groupProjects(projects, 'zzz')).toEqual({ groups: [], unreadable: [] });
  });
});

describe('a project whose file cannot be read', () => {
  it('is never told to be deleted without a word of a newer version, which is named when it is known', () => {
    expect(whyUnreadable({})).toBe(
      'This project file cannot be read. It may not have finished syncing yet (wait for the sync to finish), or it may be damaged or made by a newer version of the app. Deleting it starts the play afresh.',
    );
    expect(whyUnreadable({ newer: { plays: [] } })).toBe(
      'This project was made by a newer version of osu-replay-director. Update the app to open it.',
    );
  });
});

describe('the version a play opens with in the list', () => {
  const at = (id: string, modifiedAt: number, shape?: 'vertical'): ProjectSummary =>
    summary({ id: id.repeat(12), modifiedAt, ...(shape === undefined ? {} : { shape }) });
  const tagsOf = (...versions: ProjectSummary[]) => {
    const [group] = groupProjects(versions, '').groups;
    return {
      opens: group!.opens.id[0],
      tags: group!.versions.map((version) => [
        version.id[0],
        versionTag(group!, version)?.text ?? null,
      ]),
    };
  };

  it('is the horizontal one, and a vertical one edited later is only the last edited', () => {
    expect(tagsOf(at('a', 1), at('b', 2), at('c', 3, 'vertical'))).toEqual({
      opens: 'b',
      tags: [
        ['c', 'Last edited'],
        ['b', 'Opens by default'],
        ['a', null],
      ],
    });
  });

  it('is told in one tag when it is the last edited too', () => {
    const both = 'Last edited · opens by default';
    expect(tagsOf(at('a', 1, 'vertical'), at('b', 2)).tags[0]).toEqual(['b', both]);
    expect(tagsOf(at('a', 1, 'vertical'), at('b', 2, 'vertical')).tags[0]).toEqual(['b', both]);
  });

  it('is not told for a play with one version', () => {
    expect(tagsOf(at('a', 1))).toEqual({ opens: 'a', tags: [['a', null]] });
  });
});

describe('the replays of a project in the list', () => {
  const OTHER = 'ef'.repeat(16);
  const listed = (hash: string, mods: string[]) =>
    ({
      id: `imported:${hash}`,
      info: { playerName: 'Ostrelle', mods: mods.map((acronym) => ({ acronym })) },
    }) as unknown as IndexedReplay;
  const two = summary(
    {},
    {
      plays: [HASH, OTHER].map((hash) => ({ kind: 'replay', hash }) as const),
      players: ['Ostrelle', 'Ostrelle'],
    },
  );

  it('are named as the studio names them', () => {
    const index = { replays: [listed(OTHER, ['HR']), listed(HASH, [])] };
    expect(replaysOfProject(two, index)).toEqual(['Ostrelle · NM', 'Ostrelle · HR']);
    expect(replaysOfProject(summary(), index)).toEqual([]);
  });

  it('are told by their players when one is not in the library', () => {
    expect(replaysOfProject(two, { replays: [listed(HASH, [])] })).toEqual([
      'Ostrelle',
      'Ostrelle',
    ]);
  });
});
