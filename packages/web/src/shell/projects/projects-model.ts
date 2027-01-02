/**
 * The projects tab apart from the DOM: which projects the search box keeps, and the play a
 * project opens (a replay, or a difficulty played by Auto) when its beatmap is in the library.
 */

import type { ProjectPlay, ProjectSummary } from '@ord/core';
import {
  defaultVersion,
  findByHash,
  foldName,
  madeByNewer,
  playKeyOf,
  shapeOfVersion,
  versionsOf,
} from '@ord/core';
import type {
  IndexedDifficulty,
  IndexedReplay,
  LibraryIndex,
} from '../../library/library-index.ts';
import { missingReplayOf } from '../../project/missing-replay.ts';
import { replayNames } from '../../ui/replay-names.ts';

/** The projects whose name, title, subtitle or players hold every word of `search` (case aside, as the library's search). */
export function matchingProjects(
  projects: readonly ProjectSummary[],
  search: string,
): ProjectSummary[] {
  const words = foldName(search)
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return [...projects];
  return projects.filter((project) => {
    const { meta } = project;
    const text = foldName(
      meta === null
        ? ''
        : [meta.name, meta.title, meta.subtitle, ...(meta.players ?? [])].join(' '),
    );
    return words.every((word) => text.includes(word));
  });
}

/** The versions of one play, as the Projects tab groups them. */
export interface PlayGroup {
  /** `playKeyOf` the play: what the group is told by. */
  readonly key: string;
  readonly play: ProjectPlay;
  /** All the play's readable versions, the one saved last first. */
  readonly versions: readonly ProjectSummary[];
  /** The version its button opens: the play's own (see `defaultVersion`), else one with another play. */
  readonly opens: ProjectSummary;
  /** The versions the search keeps, in the same order; the group is listed when there are any. */
  readonly shown: readonly ProjectSummary[];
}

/** What the Projects tab lists: the plays with versions, and the files that cannot be read. */
interface ProjectGroups {
  /** The play with the version saved last first. */
  readonly groups: readonly PlayGroup[];
  /** Files that could not be read (the search keeps those it keeps when it has no words). */
  readonly unreadable: readonly ProjectSummary[];
}

/**
 * The projects grouped by the play they are made for (the first play of a project), the play with
 * the version saved last first, as the search box keeps them: a group is there when one of its
 * versions is kept, and lists those. Files that cannot be read are last, for deleting.
 */
export function groupProjects(projects: readonly ProjectSummary[], search: string): ProjectGroups {
  const kept = new Set(matchingProjects(projects, search).map((project) => project.id));
  const plays = new Map<string, ProjectPlay>();
  for (const project of projects) {
    const play = project.damaged ? undefined : project.meta?.plays[0];
    if (play !== undefined && !plays.has(playKeyOf(play))) plays.set(playKeyOf(play), play);
  }
  const groups = [...plays].map(([key, play]): PlayGroup => {
    const versions = versionsOf(projects, play).filter(
      (project) => project.meta !== null && playKeyOf(project.meta.plays[0]!) === key,
    );
    const opens =
      defaultVersion(versions, play) ??
      versions.find((version) => shapeOfVersion(version) === 'horizontal') ??
      versions[0]!;
    return {
      key,
      play,
      versions,
      opens,
      shown: versions.filter((project) => kept.has(project.id)),
    };
  });
  return {
    groups: groups
      .filter((group) => group.shown.length > 0)
      .sort(
        (a, b) => b.versions[0]!.modifiedAt - a.versions[0]!.modifiedAt || (a.key < b.key ? -1 : 1),
      ),
    unreadable: projects
      .filter((project) => (project.damaged || project.meta === null) && kept.has(project.id))
      .sort((a, b) => b.modifiedAt - a.modifiedAt),
  };
}

/** What the row of `version` says of it among its play's versions; null for a play with one version. */
export function versionTag(
  group: Pick<PlayGroup, 'versions' | 'opens'>,
  version: ProjectSummary,
): { name: 'last-edited' | 'opens-by-default'; text: string } | null {
  if (group.versions.length < 2) return null;
  const opens = version === group.opens;
  if (version === group.versions[0]) {
    return { name: 'last-edited', text: opens ? 'Last edited · opens by default' : 'Last edited' };
  }
  return opens ? { name: 'opens-by-default', text: 'Opens by default' } : null;
}

export function whyUnreadable(project: Pick<ProjectSummary, 'newer'>): string {
  return project.newer
    ? madeByNewer('This project')
    : 'This project file cannot be read. It may not have finished syncing yet (wait for the sync to finish), or it may be damaged or made by a newer version of the app. Deleting it starts the play afresh.';
}

function indexedReplay(
  { replays }: Pick<LibraryIndex, 'replays'>,
  hash: string,
): IndexedReplay | undefined {
  return replays.find(
    ({ id, info: { alsoIn } }) =>
      findByHash([{ id, ...(alsoIn && { alsoIn }) }], hash) !== undefined,
  );
}

/**
 * What the list calls the replays of a project of several, none for a project of one: whose each
 * is where the library does not list them all.
 */
export function replaysOfProject(
  { meta }: Pick<ProjectSummary, 'meta'>,
  index: Pick<LibraryIndex, 'replays'>,
): string[] {
  if (meta?.players === undefined) return [];
  const listed = meta.plays.flatMap((play) =>
    play.kind === 'auto' ? [] : (indexedReplay(index, play.hash)?.info ?? []),
  );
  return listed.length === meta.plays.length
    ? replayNames(listed)
    : meta.players.filter((player) => player !== '');
}

/** Why {@link playOfProject} says `missing`, for the user. */
export function whyMissing(
  { meta }: Pick<ProjectSummary, 'meta'>,
  index: Pick<LibraryIndex, 'replays'>,
): string {
  const listed = (hash: string): boolean => indexedReplay(index, hash) !== undefined;
  return (
    (meta === null ? null : missingReplayOf(meta, listed)) ??
    'The beatmap (or replay) of this project is not in the library. Import it, then open the project again.'
  );
}

/** The play a project opens: its difficulty, its replay (null for Auto) and its id. */
export interface PlayToOpen {
  readonly difficulty: IndexedDifficulty;
  readonly replay: IndexedReplay | null;
  /** The project's id: the version is opened by it, not the play's latest. */
  readonly id: string;
}

/**
 * The play `project` opens, or why it cannot be opened yet: `damaged` (its file cannot be read),
 * or `missing` (one of its replays or its beatmap is not in the library). A replay is found by its
 * hash whatever source lists it, Auto's difficulty by its MD5 in any set.
 */
export function playOfProject(
  project: Pick<ProjectSummary, 'id' | 'meta' | 'damaged'>,
  index: Pick<LibraryIndex, 'sets' | 'replays'>,
): PlayToOpen | 'damaged' | 'missing' {
  if (project.damaged || project.meta === null) return 'damaged';
  const [target] = project.meta.plays;
  if (target === undefined) return 'damaged';
  if (target.kind === 'replay') {
    const replay = indexedReplay(index, target.hash);
    const others = project.meta.plays.slice(1);
    const isThere = (play: ProjectPlay): boolean =>
      play.kind === 'auto' || indexedReplay(index, play.hash) !== undefined;
    return replay?.difficulty && others.every(isThere)
      ? { difficulty: replay.difficulty, replay, id: project.id }
      : 'missing';
  }
  for (const set of index.sets) {
    const difficulty = set.difficulties.find((entry) => entry.info.md5 === target.md5);
    if (difficulty !== undefined) return { difficulty, replay: null, id: project.id };
  }
  return 'missing';
}
