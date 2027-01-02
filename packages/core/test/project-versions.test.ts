import { describe, expect, it } from 'vitest';
import { isProjectId, newProjectId, playKeyOf, projectIdOfFile } from '../src/project/ids.ts';
import type { ProjectMeta, ProjectPlay, ProjectSummary } from '../src/api-projects.ts';
import { checkProjectMeta, projectNameProblem } from '../src/project/meta.ts';
import {
  defaultVersion,
  freeVersionName,
  latestOfShape,
  savedByNewer,
  namesOf,
  nextVersionName,
  versionNameProblem,
  versionNames,
  comparisonVersionName,
  opponentChangedName,
  verticalVersionName,
  versionsOf,
} from '../src/project/versions.ts';

const REPLAY: ProjectPlay = { kind: 'replay', hash: 'a'.repeat(32) };
const AUTO: ProjectPlay = { kind: 'auto', md5: 'b'.repeat(32) };

const META: ProjectMeta = {
  name: 'Song',
  plays: [REPLAY],
  title: 'Artist - Song [Hard]',
  subtitle: 'Replay by someone',
  beatmapMd5: 'c'.repeat(32),
  durationMs: 90_000,
  mediaCount: 2,
  createdAt: 1000,
};

describe('project ids', () => {
  it('are 12 characters of 0-9 and a-z, and different every time', () => {
    const ids = new Set(Array.from({ length: 500 }, () => newProjectId()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[0-9a-z]{12}$/);
    // Every character of the alphabet turns up, so that none is left out.
    const seen = new Set([...ids].join(''));
    expect(seen.size).toBe(36);
  });

  it('are told from other strings, such as the 32 characters the files of keys had', () => {
    expect(isProjectId('0123456789ab')).toBe(true);
    for (const value of [
      '',
      'abc',
      'ABCDEFGHIJKL',
      '0123456789abc',
      'a'.repeat(32),
      '../etc/pas',
      12,
      null,
    ]) {
      expect(isProjectId(value), String(value)).toBe(false);
    }
  });
});

describe('the file of a project', () => {
  it('is named by the id alone, and any other name is no project’s', () => {
    expect(projectIdOfFile('0123456789ab.json')).toBe('0123456789ab');
    for (const name of [
      '',
      '0123456789ab',
      '0123456789ab.json.damaged',
      '0123456789ab.json.tmp',
      '0123456789abc.json',
      `${'0'.repeat(32)}.json`,
      'ABCDEFGHIJKL.json',
      '../0123456789ab.json',
    ]) {
      expect(projectIdOfFile(name), name).toBeNull();
    }
  });
});

describe('the key of a play', () => {
  it('is the same for the same play and different for another', () => {
    expect(playKeyOf(REPLAY)).toBe(`replay:${'a'.repeat(32)}`);
    expect(playKeyOf(AUTO)).toBe(`auto:${'b'.repeat(32)}`);
    expect(playKeyOf({ kind: 'replay', hash: 'a'.repeat(32) })).toBe(playKeyOf(REPLAY));
    // The same digits as a replay and as a difficulty are not the same play.
    expect(playKeyOf({ kind: 'auto', md5: 'a'.repeat(32) })).not.toBe(playKeyOf(REPLAY));
  });
});

describe('the name of a version', () => {
  it('is 1 to 80 characters without the spaces around it, and has no control characters', () => {
    expect(projectNameProblem('Final cut')).toBeNull();
    expect(projectNameProblem('x'.repeat(80))).toBeNull();
    expect(projectNameProblem(`  ${'x'.repeat(80)}  `)).toBeNull();
    expect(projectNameProblem('x'.repeat(81))).toMatch(/80/);
    expect(projectNameProblem('')).toMatch(/empty/);
    expect(projectNameProblem('   ')).toMatch(/empty/);
    expect(projectNameProblem('tab\there')).toMatch(/control/);
    expect(projectNameProblem('line\nbreak')).toMatch(/control/);
    expect(projectNameProblem('nul\0')).toMatch(/control/);
    expect(projectNameProblem('del\u007f')).toMatch(/control/);
    // Characters count, not UTF-16 units.
    expect(projectNameProblem('🎵'.repeat(80))).toBeNull();
    expect(projectNameProblem('🎵'.repeat(81))).not.toBeNull();
  });

  it('for a copy is the first free "<name> <n>", counting on from a number that ends the name', () => {
    expect(nextVersionName('A', [])).toBe('A 2');
    expect(nextVersionName('A', ['A'])).toBe('A 2');
    expect(nextVersionName('A', ['A', 'A 2'])).toBe('A 3');
    // Not "Final cut 2 2".
    expect(nextVersionName('Final cut 2', ['Final cut', 'Final cut 2'])).toBe('Final cut 3');
    expect(nextVersionName('Final cut 2', [])).toBe('Final cut 2');
    expect(nextVersionName('Final cut 7', ['Final cut 2'])).toBe('Final cut 3');
    // A gap is filled; case is not a difference.
    expect(nextVersionName('A', ['A 2', 'A 4'])).toBe('A 3');
    expect(nextVersionName('A', ['a 2'])).toBe('A 3');
    expect(nextVersionName('é', ['é 2'.normalize('NFD')])).toBe('é 3');
    // A number that is part of the name, not a copy's, has no space before it.
    expect(nextVersionName('Song2024', [])).toBe('Song2024 2');
    // The result still fits a name.
    const long = 'x'.repeat(80);
    const next = nextVersionName(long, [long]);
    expect(next).toBe(`${'x'.repeat(78)} 2`);
    expect(projectNameProblem(next)).toBeNull();
  });

  it('is kept as it is when it is free', () => {
    expect(freeVersionName('Song', [])).toBe('Song');
    expect(freeVersionName('Song', ['Other'])).toBe('Song');
    expect(freeVersionName('Song', ['song'])).toBe('Song 2');
    expect(freeVersionName('Song', ['Song', 'Song 2'])).toBe('Song 3');
  });

  it('is always a name the rules accept, whatever the text it is made from', () => {
    const long = 'x'.repeat(90);
    const cut = 'x'.repeat(80);
    expect(freeVersionName(long, [])).toBe(cut);
    // The cut name is taken: the next one still fits.
    const next = freeVersionName(long, [cut]);
    expect(next).toBe(`${'x'.repeat(78)} 2`);
    expect(projectNameProblem(next)).toBeNull();
    // Control characters go, the spaces around the text too.
    expect(freeVersionName('Song\u0007 \n[Hard]\u0000', [])).toBe('Song   [Hard]');
    expect(freeVersionName('  Song  ', [])).toBe('Song');
    // Nothing left: a name of its own.
    for (const empty of ['', '   ', '\u0007\n', '\t']) {
      const name = freeVersionName(empty, []);
      expect(name).toBe('Untitled');
      expect(projectNameProblem(name)).toBeNull();
    }
    expect(freeVersionName('', ['untitled'])).toBe('Untitled 2');
    // A cut that lands on a surrogate pair keeps whole characters.
    const name = freeVersionName('🎵'.repeat(90), []);
    expect(Array.from(name)).toHaveLength(80);
    expect(projectNameProblem(name)).toBeNull();
  });
});

function summary(
  id: string,
  over: {
    modifiedAt?: number;
    createdAt?: number;
    plays?: ProjectPlay[];
    damaged?: boolean;
    shape?: 'vertical';
  },
): ProjectSummary {
  const damaged = over.damaged ?? false;
  return {
    id,
    meta: damaged
      ? null
      : { ...META, name: id, plays: over.plays ?? [REPLAY], createdAt: over.createdAt ?? 0 },
    modifiedAt: over.modifiedAt ?? 0,
    bytes: 10,
    damaged,
    ...(over.shape === undefined ? {} : { shape: over.shape }),
  };
}

describe('the version a play opens with', () => {
  it('is the one saved last', () => {
    const projects = [
      summary('older', { modifiedAt: 100 }),
      summary('newest', { modifiedAt: 300 }),
      summary('middle', { modifiedAt: 200 }),
    ];
    expect(defaultVersion(projects, REPLAY)?.id).toBe('newest');
  });

  it('is a horizontal one, however new a vertical one is, and a vertical one only alone', () => {
    const wide = [
      summary('wide-old', { modifiedAt: 100 }),
      summary('wide-new', { modifiedAt: 200 }),
    ];
    const tall = [
      summary('tall-old', { modifiedAt: 300, shape: 'vertical' }),
      summary('tall-new', { modifiedAt: 400, shape: 'vertical' }),
    ];
    expect(defaultVersion([...tall, ...wide], REPLAY)?.id).toBe('wide-new');
    expect(defaultVersion(tall, REPLAY)?.id).toBe('tall-new');
    expect(latestOfShape([...wide, ...tall], REPLAY, 'vertical')?.id).toBe('tall-new');
    expect(latestOfShape([...wide, ...tall], REPLAY, 'horizontal')?.id).toBe('wide-new');
    expect(latestOfShape(wide, REPLAY, 'vertical')).toBeNull();
    expect(latestOfShape(tall, AUTO, 'vertical')).toBeNull();
  });

  it('is decided by the time it was made, then the smaller id, whatever the order of the list', () => {
    const projects = [
      summary('b', { modifiedAt: 100, createdAt: 5 }),
      summary('c', { modifiedAt: 100, createdAt: 9 }),
      summary('a', { modifiedAt: 100, createdAt: 9 }),
      summary('d', { modifiedAt: 99, createdAt: 99 }),
    ];
    for (const order of [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [2, 0, 3, 1],
      [1, 3, 0, 2],
    ]) {
      expect(
        defaultVersion(
          order.map((i) => projects[i]!),
          REPLAY,
        )?.id,
      ).toBe('a');
    }
  });

  it('ignores damaged files and the versions of other plays; none gives null', () => {
    const projects = [
      summary('damaged', { modifiedAt: 900, damaged: true }),
      // Whatever the header says, a file marked damaged is not a version to open.
      { ...summary('flagged', { modifiedAt: 950 }), damaged: true },
      summary('other', { modifiedAt: 800, plays: [AUTO] }),
      summary('mine', { modifiedAt: 100 }),
    ];
    expect(defaultVersion(projects, REPLAY)?.id).toBe('mine');
    expect(defaultVersion(projects, AUTO)?.id).toBe('other');
    expect(defaultVersion(projects, { kind: 'auto', md5: 'f'.repeat(32) })).toBeNull();
    expect(defaultVersion([], REPLAY)).toBeNull();
  });

  it('are listed newest first, in the order the latest one is chosen by', () => {
    const projects = [
      summary('b', { modifiedAt: 100, createdAt: 5 }),
      summary('d', { modifiedAt: 99 }),
      summary('x', { modifiedAt: 500, plays: [AUTO] }),
      summary('c', { modifiedAt: 100, createdAt: 9 }),
      summary('a', { modifiedAt: 100, createdAt: 9 }),
      summary('broken', { modifiedAt: 900, damaged: true }),
      summary('e', { modifiedAt: 300 }),
    ];
    expect(versionsOf(projects, REPLAY).map((entry) => entry.id)).toEqual([
      'e',
      'a',
      'c',
      'b',
      'd',
    ]);
    expect(versionsOf([...projects].reverse(), REPLAY).map((entry) => entry.id)).toEqual([
      'e',
      'a',
      'c',
      'b',
      'd',
    ]);
  });

  it('is found by the first play of a project, and names are those of the play’s versions only', () => {
    const projects = [
      summary('one', { plays: [REPLAY] }),
      summary('two', { plays: [AUTO, REPLAY] }),
      summary('three', { plays: [AUTO] }),
      summary('broken', { damaged: true }),
    ];
    expect(versionNames(projects, REPLAY)).toEqual(['one']);
    expect(versionNames(projects, AUTO).sort()).toEqual(['three', 'two']);
  });
});

describe('the name of a vertical version', () => {
  it('is that of the version it is made from and the shape, numbered when taken', () => {
    expect(verticalVersionName('Final cut', ['Final cut'])).toBe('Final cut (Vertical)');
    expect(verticalVersionName('Final cut', ['final cut (vertical)'])).toBe(
      'Final cut (Vertical) 2',
    );
    expect(verticalVersionName('Cut 2', [])).toBe('Cut 2 (Vertical)');
  });

  it('says the shape once, whatever the horizontal one is called', () => {
    expect(verticalVersionName('Cut (Vertical)', ['Cut (Vertical)'])).toBe('Cut (Vertical) 2');
    expect(verticalVersionName('Cut (vertical) 2', ['Cut (vertical) 2'])).toBe('Cut (Vertical)');
    expect(verticalVersionName('Cut (Vertical) 2', ['Cut (Vertical) 2', 'Cut (Vertical)'])).toBe(
      'Cut (Vertical) 3',
    );
    expect(verticalVersionName('(Vertical)', [])).toBe('Untitled (Vertical)');
  });

  it('keeps the shape at the end of a long name, and is always a name the rules accept', () => {
    const name = verticalVersionName('x'.repeat(80), []);
    expect(name).toMatch(/^x+ \(Vertical\)$/);
    const next = verticalVersionName('x'.repeat(80), [name]);
    expect(next).toBe(`${name} 2`);
    for (const made of [
      name,
      next,
      verticalVersionName('', []),
      verticalVersionName('🎵'.repeat(90), []),
    ]) {
      expect(projectNameProblem(made)).toBeNull();
      expect(made).toMatch(/\(Vertical\)/);
    }
  });
});

describe('the meta of a project', () => {
  const problem = (value: unknown): string | undefined => {
    const checked = checkProjectMeta(value);
    return 'problem' in checked ? checked.problem : undefined;
  };

  it('is accepted whole, with the name cut of the spaces around it', () => {
    expect(checkProjectMeta(META)).toEqual(META);
    expect(checkProjectMeta({ ...META, name: '  Final cut  ' })).toMatchObject({
      name: 'Final cut',
    });
    expect(checkProjectMeta({ ...META, plays: [AUTO], beatmapMd5: null })).toMatchObject({
      plays: [AUTO],
      beatmapMd5: null,
    });
  });

  it('has one play, or two different replays', () => {
    const other: ProjectPlay = { kind: 'replay', hash: 'd'.repeat(32) };
    const both = { ...META, plays: [REPLAY, other], players: ['One', 'Two'] };
    expect(checkProjectMeta(both)).toEqual(both);
    expect(problem({ ...both, players: undefined })).toMatch(/players/);
    expect(problem({ ...both, players: ['One'] })).toMatch(/players/);
    expect(problem({ ...both, players: ['One', 2] })).toMatch(/players\[1\]/);
    expect(problem({ ...META, players: ['One'] })).toMatch(/players/);
    expect(problem({ ...META, plays: [] })).toMatch(/plays/);
    expect(problem({ ...META, plays: [REPLAY, AUTO] })).toMatch(/plays\[1\]\.kind/);
    expect(problem({ ...META, plays: [AUTO, REPLAY] })).toMatch(/plays\[0\]\.kind/);
    expect(problem({ ...META, plays: [REPLAY, REPLAY] })).toMatch(/plays\[1\]/);
    expect(problem({ ...META, plays: [REPLAY, other, REPLAY] })).toMatch(/plays/);
    expect(problem({ ...META, plays: REPLAY })).toMatch(/plays/);
    const without: Partial<ProjectMeta> = { ...META };
    delete without.plays;
    expect(problem(without)).toMatch(/plays/);
  });

  it('names a play by the right kind of hash', () => {
    for (const play of [
      { kind: 'replay', hash: 'abc' },
      { kind: 'replay', hash: 'A'.repeat(32) },
      { kind: 'replay', md5: 'a'.repeat(32) },
      { kind: 'auto', md5: 'xyz' },
      { kind: 'auto', hash: 'a'.repeat(32) },
      { kind: 'auto' },
      { kind: 'other', hash: 'a'.repeat(32) },
      { kind: 'replay', hash: 'a'.repeat(32), extra: 1 },
      'replay',
      null,
    ]) {
      expect(problem({ ...META, plays: [play] }), JSON.stringify(play)).toMatch(/plays\[0\]/);
    }
  });

  it('has a name that passes the name rules', () => {
    for (const name of ['', '   ', 'x'.repeat(81), 'bell\u0007', 7, null]) {
      expect(problem({ ...META, name }), String(name)).toMatch(/meta\.name/);
    }
  });

  it('has whole, non-negative numbers and an MD5 or null', () => {
    expect(problem({ ...META, durationMs: -1 })).toMatch(/durationMs/);
    expect(problem({ ...META, durationMs: 1.5 })).toMatch(/durationMs/);
    expect(problem({ ...META, mediaCount: Number.NaN })).toMatch(/mediaCount/);
    expect(problem({ ...META, createdAt: '1' })).toMatch(/createdAt/);
    expect(problem({ ...META, beatmapMd5: 'zz' })).toMatch(/beatmapMd5/);
    expect(problem({ ...META, beatmapMd5: undefined })).toMatch(/beatmapMd5/);
  });

  it('has exactly the fields it is made of', () => {
    expect(problem({ ...META, extra: 1 })).toBeDefined();
    expect(problem({ ...META, key: 'replay:abc' })).toBeDefined();
    expect(problem(null)).toBeDefined();
    expect(problem([])).toBeDefined();
    expect(problem('meta')).toBeDefined();
  });

  it('keeps 200 characters of a long title and subtitle, and refuses far longer ones', () => {
    const checked = checkProjectMeta({
      ...META,
      title: 't'.repeat(900),
      subtitle: 's'.repeat(300),
    });
    expect(checked).toMatchObject({ title: 't'.repeat(200), subtitle: 's'.repeat(200) });
    expect(problem({ ...META, title: 't'.repeat(2001) })).toMatch(/title/);
    expect(problem({ ...META, subtitle: 7 })).toMatch(/subtitle/);
  });
});

describe('versionNameProblem', () => {
  it('accepts a free name and refuses what a name may not be', () => {
    expect(versionNameProblem('Final cut', ['Rough cut'])).toBeNull();
    expect(versionNameProblem('   ', [])).toBe('The name is empty.');
    expect(versionNameProblem('x'.repeat(81), [])).toMatch(/longer than 80/);
    expect(versionNameProblem('a\u0007b', [])).toMatch(/control character/);
  });

  it('refuses the name of another version, whatever its case, and says which', () => {
    expect(versionNameProblem('Final cut 2', ['Final cut', 'Final cut 2'])).toBe(
      '‘Final cut 2’ is already a version of this replay.',
    );
    expect(versionNameProblem('  final CUT  ', ['Final cut'])).toBe(
      '‘final CUT’ is already a version of this replay.',
    );
    // An accent is a different name, as the file store compares.
    expect(versionNameProblem('Café', ['Cafe'])).toBeNull();
    // The same letters composed in the other way are the same name.
    expect(versionNameProblem('Cafe\u0301', ['Caf\u00e9'])).not.toBeNull();
  });
});

describe('namesOf', () => {
  it('lists the names of the readable versions, leaving out the one excepted', () => {
    const versions = [summary('a', {}), summary('b', {}), summary('c', { damaged: true })];
    expect(namesOf(versions)).toEqual(['a', 'b']);
    expect(namesOf(versions, 'a')).toEqual(['b']);
    expect(namesOf(versions, null)).toEqual(['a', 'b']);
  });
});

describe('a play a newer version saved', () => {
  const own: ProjectSummary = { id: 'a', meta: META, modifiedAt: 100, bytes: 1, damaged: false };
  const newer = (modifiedAt: number, plays: ProjectPlay[] = [REPLAY]): ProjectSummary => ({
    ...own,
    meta: null,
    modifiedAt,
    damaged: true,
    newer: { plays },
  });

  it('is told while that project is the one saved last', () => {
    expect(savedByNewer([newer(1)], REPLAY)).toBe(true);
    expect(savedByNewer([own, newer(101)], REPLAY)).toBe(true);
    expect(savedByNewer([own, newer(99)], REPLAY)).toBe(false);
    expect(savedByNewer([own, newer(101, [AUTO])], REPLAY)).toBe(false);
    expect(savedByNewer([own, newer(101, [])], REPLAY)).toBe(false);
    expect(
      savedByNewer([own, { ...own, meta: null, modifiedAt: 101, damaged: true }], REPLAY),
    ).toBe(false);
  });

  it('counts only when it is the version the play would open with', () => {
    const vertical = { shape: 'vertical' as const };
    // A vertical project of a newer version is not what the play opens with beside a horizontal one.
    expect(savedByNewer([own, { ...newer(101), ...vertical }], REPLAY)).toBe(false);
    // A horizontal one is, however old, beside a vertical one alone.
    expect(savedByNewer([{ ...own, ...vertical }, newer(1)], REPLAY)).toBe(true);
    expect(
      savedByNewer(
        [
          { ...own, ...vertical },
          { ...newer(101), ...vertical },
        ],
        REPLAY,
      ),
    ).toBe(true);
    expect(
      savedByNewer(
        [
          { ...own, ...vertical },
          { ...newer(99), ...vertical },
        ],
        REPLAY,
      ),
    ).toBe(false);
  });
});

describe('the name of a version that compares two plays', () => {
  it('is the name with who is compared after it, and a number when it is taken', () => {
    expect(comparisonVersionName('Copper Tide', 'Marlowick', ['Copper Tide'])).toBe(
      'Copper Tide (vs Marlowick)',
    );
    expect(comparisonVersionName('Copper Tide', 'Marlowick', ['copper tide (vs marlowick)'])).toBe(
      'Copper Tide (vs Marlowick) 2',
    );
  });

  it('leaves out that the version it is made from is vertical, which its own vertical one says', () => {
    for (const from of ['Copper Tide (Vertical)', 'Copper Tide (vertical) 2']) {
      const name = comparisonVersionName(from, 'Marlowick', []);
      expect(name).toBe('Copper Tide (vs Marlowick)');
      expect(verticalVersionName(name, [])).toBe('Copper Tide (vs Marlowick) (Vertical)');
    }
  });

  it('takes the place of who the version it is made from compares with, once', () => {
    const from = comparisonVersionName('Copper Tide', 'Marlowick', []);
    expect(comparisonVersionName(from, 'Fennisk', [], 'Marlowick')).toBe(
      'Copper Tide (vs Fennisk)',
    );
    for (const name of [
      'Copper Tide (vs Marlowick) 2',
      'Copper Tide (VS MARLOWICK) (Vertical)',
      'Copper Tide (vs Marlowick) (Vertical) 3',
    ]) {
      expect(comparisonVersionName(name, 'Fennisk', [], 'Marlowick'), name).toBe(
        'Copper Tide (vs Fennisk)',
      );
    }
    const long = comparisonVersionName('N'.repeat(80), 'P'.repeat(200), []);
    expect(comparisonVersionName(long, 'Fennisk', [], 'P'.repeat(200))).toMatch(
      /^N+ \(vs Fennisk\)$/,
    );
  });

  it('keeps a name the user gave, and who it names when the version is not of them', () => {
    expect(comparisonVersionName('Copper Tide vs rivals', 'Fennisk', [], 'Marlowick')).toBe(
      'Copper Tide vs rivals (vs Fennisk)',
    );
    expect(comparisonVersionName('Copper Tide (vs Oaken)', 'Fennisk', [], 'Marlowick')).toBe(
      'Copper Tide (vs Oaken) (vs Fennisk)',
    );
  });

  it('cuts the name, not who is compared, to a name a version may have', () => {
    const name = comparisonVersionName('N'.repeat(80), 'Marlowick · HDHR', []);
    expect(name).toMatch(/^N+ \(vs Marlowick · HDHR\)$/);
    expect(projectNameProblem(name)).toBeNull();
    const both = comparisonVersionName('N'.repeat(80), 'P'.repeat(200), []);
    expect(both).toMatch(/^N{5,} \(vs P{20,}\)$/);
    expect(projectNameProblem(both)).toBeNull();
    expect(comparisonVersionName('N'.repeat(80), 'P'.repeat(200), [both])).toBe(`${both} 2`);
  });
});

describe('the name of a comparison whose opponent changes', () => {
  it('names the new opponent in place of the old, keeping (Vertical) and taking a free number', () => {
    expect(opponentChangedName('Copper Tide (vs Marlowick)', 'Marlowick', 'Fennisk', [])).toBe(
      'Copper Tide (vs Fennisk)',
    );
    for (const number of [2, 10, 999]) {
      const name = `Copper Tide (vs Marlowick) ${number}`;
      expect(opponentChangedName(name, 'Marlowick', 'Fennisk', []), name).toBe(
        'Copper Tide (vs Fennisk)',
      );
    }
    expect(
      opponentChangedName('Copper Tide (vs Marlowick) (Vertical) 3', 'Marlowick', 'Fennisk', []),
    ).toBe('Copper Tide (vs Fennisk) (Vertical)');
    expect(
      opponentChangedName('Copper Tide (vs Marlowick)', 'Marlowick', 'Fennisk', [
        'copper tide (vs fennisk)',
      ]),
    ).toBe('Copper Tide (vs Fennisk) 2');
    const long = comparisonVersionName('N'.repeat(80), 'P'.repeat(200), []);
    expect(opponentChangedName(long, 'P'.repeat(200), 'Fennisk', [])).toMatch(
      /^N+ \(vs Fennisk\)$/,
    );
  });

  it('leaves a name the user gave', () => {
    for (const name of [
      'My best run',
      'Copper Tide (vs Oaken)',
      'Copper Tide (vs Marlowick) x',
      'Finals (vs Marlowick) 2026',
      'Finals (vs Marlowick) (Vertical) 2026',
    ]) {
      expect(opponentChangedName(name, 'Marlowick', 'Fennisk', []), name).toBeNull();
    }
  });
});
