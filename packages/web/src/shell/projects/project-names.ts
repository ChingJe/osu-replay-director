import type { ProjectReplayNamed, ProjectSummary } from '@ord/core';
import { el } from '../../dom.ts';
import { playerLabel } from '../../library/replay-model.ts';
import { playerNames, replayNames } from '../../ui/replay-names.ts';

/** What tells a project from others in a message: its version's name, or the file's when it cannot be read. */
export function nameOfProject(project: ProjectSummary): string {
  return project.meta?.name ?? `${project.id}.json`;
}

/** “A”, “A” and “B”, or “A” and 3 more. */
export function namesInShort(projects: readonly ProjectSummary[]): string {
  const [first, second] = projects.map((project) => `“${nameOfProject(project)}”`);
  if (projects.length > 2) return `${first} and ${projects.length - 1} more`;
  return second === undefined ? first! : `${first} and ${second}`;
}

/** What a dialog calls each of `replays`, two of one player told apart. */
export function replayLabels(replays: readonly ProjectReplayNamed[]): string[] {
  const facts = replays.flatMap(({ replay }) => replay ?? []);
  if (facts.length === replays.length) return playerNames(facts);
  const players = replays.map(({ player }) => playerLabel({ playerName: player }));
  if (new Set(players).size === players.length) return players;
  return replays.map(({ replay }, index) =>
    replay === null ? players[index]! : replayNames([replay])[0]!,
  );
}

/** How a row or a message speaks of each replay of a project: by its player where there are two. */
export function replaySubjects(replays: readonly ProjectReplayNamed[]): (hash: string) => string {
  const labels = replayLabels(replays);
  const two = replays.length > 1;
  const subjects = new Map(
    replays.map(({ hash }, index) => [
      hash,
      two ? `The replay of ${labels[index]!}` : 'The replay',
    ]),
  );
  return (hash) => subjects.get(hash)!;
}

/** A message for each replay of `replays` whose hash is in `unread`. */
export function unreadLines(
  replays: readonly ProjectReplayNamed[],
  unread: readonly string[],
): string[] {
  const subject = replaySubjects(replays);
  return unread.map((hash) => `${subject(hash)} could not be read, so it is not in the file.`);
}

function playText({ meta }: ProjectSummary): string {
  if (meta === null) return 'Cannot be read';
  return meta.subtitle === '' ? meta.title : `${meta.title} · ${meta.subtitle}`;
}

/** The projects by name, in a box that scrolls; `extra` is drawn at the end of a project's line. */
export function projectNames(
  projects: readonly ProjectSummary[],
  extra?: (project: ProjectSummary) => HTMLElement,
): HTMLElement {
  return el(
    'ul',
    { class: 'library-users project-names', attrs: { tabindex: '0', 'aria-label': 'Projects' } },
    projects.map((project) =>
      el('li', { attrs: { 'data-named': project.id } }, [
        el('b', { text: nameOfProject(project) }),
        el('span', { text: playText(project) }),
        extra?.(project) ?? null,
      ]),
    ),
  );
}

export interface ProjectProblem {
  readonly project: ProjectSummary;
  readonly why: string;
}

export function problemList(problems: readonly ProjectProblem[]): HTMLElement {
  return el(
    'ul',
    { class: 'library-users project-names', attrs: { tabindex: '0', 'aria-label': 'Projects' } },
    problems.map(({ project, why }) =>
      el('li', { attrs: { 'data-named': project.id } }, [
        el('b', { text: nameOfProject(project) }),
        el('span', { text: why }),
      ]),
    ),
  );
}
