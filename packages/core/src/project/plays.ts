import type { ProjectPlay } from '../api-projects.ts';
import { OTHER_PLAYS } from '../edit/edit-timeline.ts';
import { fail, firstProblem, isPlainObject, list } from '../field-checks.ts';
import { checkProjectPlay } from '../library/project-play.ts';
import { playKeyOf } from './ids.ts';

/** `value` as the plays of one project: the first, then other replays when the first is one. */
export function checkProjectPlays(value: unknown, path: string): ProjectPlay[] {
  const entries = list(value, path, 1 + OTHER_PLAYS.length);
  if (entries.length === 0) fail(path, 'a list of at least one play');
  const plays = entries.map((play, index) => checkProjectPlay(play, `${path}[${index}]`));
  if (plays.length > 1) {
    const known = new Set<string>();
    plays.forEach((play, index) => {
      if (play.kind !== 'replay') fail(`${path}[${index}].kind`, 'replay beside another play');
      if (known.has(playKeyOf(play))) {
        fail(`${path}[${index}]`, 'another replay than the plays before it');
      }
      known.add(playKeyOf(play));
    });
  }
  return plays;
}

/**
 * The plays the stored `project` is made for when its first is `first`: that one and those its
 * time line names (`EditTimeline.others`); or what is wrong with them.
 */
export function playsOfProject(
  first: ProjectPlay,
  project: unknown,
): ProjectPlay[] | { problem: string } {
  const timeline = isPlainObject(project) ? project.timeline : undefined;
  if (!isPlainObject(timeline) || !Object.hasOwn(timeline, 'others')) return [first];
  let plays: ProjectPlay[] = [];
  const problem = firstProblem(() => {
    const others = list(timeline.others, 'timeline.others', OTHER_PLAYS.length);
    if (others.length === 0) fail('timeline.others', 'left out where there is one play');
    const replays = others.map((other) => (isPlainObject(other) ? other.replay : other));
    plays = checkProjectPlays([first, ...replays], 'plays');
  });
  return problem === null ? plays : { problem };
}

export function samePlays(a: readonly ProjectPlay[], b: readonly ProjectPlay[]): boolean {
  return (
    a.length === b.length && a.every((play, index) => playKeyOf(play) === playKeyOf(b[index]!))
  );
}
