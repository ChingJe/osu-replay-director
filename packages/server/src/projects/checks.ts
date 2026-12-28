/** Checks of what the page asks the projects of the library for: an id, a meta, a name. */

import { checkProjectMeta, isProjectId, playsOfProject, projectNameProblem } from '@ord/core';
import type { ProjectMeta, ProjectPlay } from '@ord/core';
import { OrdError } from '../errors.ts';

/** `id`; BAD_REQUEST when it is not a project id (it names a file, so it is never taken as it comes). */
export function checkedId(id: string): string {
  if (!isProjectId(id)) throw new OrdError('BAD_REQUEST', 'That is not a project id.');
  return id;
}

/** `meta` as the page gave it, cut and checked; BAD_REQUEST when it is not a project's meta. */
export function checkedMeta(meta: unknown): ProjectMeta {
  const checked = checkProjectMeta(meta);
  if ('problem' in checked) {
    throw new OrdError(
      'BAD_REQUEST',
      `That project is not described properly: ${checked.problem}.`,
    );
  }
  return checked;
}

/** The plays of `project`, whose first is `first`; BAD_REQUEST when its time line names them wrongly. */
export function checkedPlays(first: ProjectPlay, project: unknown): ProjectPlay[] {
  const plays = playsOfProject(first, project);
  if ('problem' in plays) {
    throw new OrdError(
      'BAD_REQUEST',
      `The replays of this project are not valid: ${plays.problem}.`,
    );
  }
  return plays;
}

/** `name` cut of the spaces around it; BAD_REQUEST when it is not a version's name. */
export function checkedName(name: string): string {
  const problem = projectNameProblem(name);
  if (problem !== null) throw new OrdError('BAD_REQUEST', problem);
  return name.trim();
}
