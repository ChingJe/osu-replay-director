import { describe, expect, it } from 'vitest';
import type { ProjectMeta, ProjectPlay, ProjectSummary } from '../src/api-projects.ts';
import { checkProjectArchive } from '../src/project/archive.ts';
import { playsOfProject, samePlays } from '../src/project/plays.ts';
import {
  defaultVersion,
  latestOfShape,
  savedByNewer,
  versionsOf,
} from '../src/project/versions.ts';

const FIRST: ProjectPlay = { kind: 'replay', hash: 'a'.repeat(32) };
const SECOND: ProjectPlay = { kind: 'replay', hash: 'b'.repeat(32) };
const AUTO: ProjectPlay = { kind: 'auto', md5: 'c'.repeat(32) };
const other = (replay: unknown) => ({ play: 2, replay, playExtent: { start: 0, end: 1000 } });

describe('the plays of a stored project', () => {
  it('are the first alone where the time line names no other', () => {
    for (const project of [{}, null, 'text', { timeline: null }, { timeline: { video: [] } }]) {
      expect(playsOfProject(FIRST, project)).toEqual([FIRST]);
    }
    expect(playsOfProject(AUTO, { timeline: {} })).toEqual([AUTO]);
  });

  it('are the first and the replays the time line names', () => {
    expect(playsOfProject(FIRST, { timeline: { others: [other(SECOND)] } })).toEqual([
      FIRST,
      SECOND,
    ]);
  });

  it.each([
    ['no other', FIRST, []],
    ['a play that is no replay', FIRST, [other(AUTO)]],
    ['a second play beside Auto', AUTO, [other(SECOND)]],
    ['the same replay twice', FIRST, [other(FIRST)]],
    ['three plays', FIRST, [other(SECOND), other({ kind: 'replay', hash: 'd'.repeat(32) })]],
    ['an entry that names none', FIRST, [null]],
    ['no list', FIRST, 'b'],
  ])('are refused for %s', (_, first, others) => {
    expect(playsOfProject(first, { timeline: { others } })).toHaveProperty('problem');
  });

  it('are compared in their order', () => {
    expect(samePlays([FIRST, SECOND], [{ ...FIRST }, { ...SECOND }])).toBe(true);
    expect(samePlays([FIRST, SECOND], [SECOND, FIRST])).toBe(false);
    expect(samePlays([FIRST], [FIRST, SECOND])).toBe(false);
    expect(samePlays([FIRST, SECOND], [FIRST])).toBe(false);
  });
});

function version(id: string, plays: ProjectPlay[], modifiedAt: number): ProjectSummary {
  const meta: ProjectMeta = {
    name: id,
    plays,
    ...(plays.length > 1 ? { players: plays.map((_, index) => `Player ${index + 1}`) } : {}),
    title: 'Made Up - Song [Hard]',
    subtitle: 'Replay by Someone',
    beatmapMd5: null,
    durationMs: 1000,
    mediaCount: 0,
    createdAt: 1,
  };
  return { id, meta, modifiedAt, bytes: 10, damaged: false };
}

describe('the versions of a play that is in a project with two', () => {
  const alone = version('alone', [FIRST], 10);
  const both = version('both', [FIRST, SECOND], 20);
  const vertical: ProjectSummary = {
    ...version('both-tall', [FIRST, SECOND], 30),
    shape: 'vertical',
  };

  it('list the project under its first play only', () => {
    expect(versionsOf([alone, both], FIRST).map(({ id }) => id)).toEqual(['both', 'alone']);
    expect(versionsOf([alone, both], SECOND)).toEqual([]);
  });

  it('open the play alone, however late the project with two was saved', () => {
    expect(defaultVersion([alone, both, vertical], FIRST)?.id).toBe('alone');
    expect(defaultVersion([both, vertical], FIRST)).toBeNull();
    expect(latestOfShape([both, vertical], FIRST, 'vertical')).toBeNull();
  });

  it('are told of a newer file by its first play only', () => {
    const newer: ProjectSummary = {
      ...both,
      meta: null,
      damaged: true,
      newer: { plays: [FIRST, SECOND] },
    };
    expect(savedByNewer([newer], FIRST)).toBe(true);
    expect(savedByNewer([newer], SECOND)).toBe(false);
  });
});

describe('a .ordproject file', () => {
  const archive = (plays: ProjectPlay[], timeline: unknown) => ({
    format: 'osu-replay-director/project-archive',
    version: 2,
    createdAt: '2026-01-01T00:00:00Z',
    appVersion: '0.5.0',
    meta: version('both', plays, 0).meta,
    project: { timeline },
    assets: [],
    replay: null,
    beatmapSet: null,
  });

  it('holds a project with one play only', () => {
    expect(checkProjectArchive(archive([FIRST], {}))).not.toHaveProperty('problem');
    const refused = { problem: 'project must be one with a single play' };
    expect(checkProjectArchive(archive([FIRST, SECOND], { others: [other(SECOND)] }))).toEqual(
      refused,
    );
    expect(checkProjectArchive(archive([FIRST, SECOND], {}))).toEqual(refused);
    expect(checkProjectArchive(archive([FIRST], { others: [other(SECOND)] }))).toEqual(refused);
  });

  it('holds a project with two plays as version 3, with a list of replays', () => {
    const pair = (plays: ProjectPlay[], timeline: unknown, replays: unknown = []) => {
      const { replay: _, ...rest } = archive(plays, timeline);
      return { ...rest, version: 3, replays };
    };
    const two = { others: [other(SECOND)] };
    const file = (hash: string) => ({ bytes: 9, sha256: hash.repeat(64) });
    expect(checkProjectArchive(pair([FIRST, SECOND], two))).not.toHaveProperty('problem');
    expect(
      checkProjectArchive(pair([FIRST, SECOND], two, [file('b'), file('a')])),
    ).not.toHaveProperty('problem');
    expect(
      checkProjectArchive(pair([FIRST, SECOND], two, [file('a'), file('b'), file('a')])),
    ).toEqual({ problem: 'replays must be a list of at most 2 entries' });
    for (const [plays, timeline] of [
      [[FIRST], {}],
      [[FIRST, SECOND], {}],
      [[SECOND, FIRST], two],
    ] as const) {
      expect(checkProjectArchive(pair([...plays], timeline))).toEqual({
        problem: 'project must be one with the two plays the file names',
      });
    }
    expect(checkProjectArchive({ ...pair([FIRST, SECOND], two), replay: null })).toHaveProperty(
      'problem',
    );
  });
});
