/** Opening a stored project whose clips have beatmap values: kept as they are, and read one by one. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { logToApp } from '../src/page-log.ts';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, PLAYER_DIM, loadProject } from './project-fixtures.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: vi.fn() }));
const warn = vi.mocked(logToApp);
beforeEach(() => warn.mockClear());

const beatmapCard = (timeline: EditTimeline) =>
  cardClipsOf(timeline).find((clip) => clip.scene === 'beatmapCard')!;

/** A project as its file has it, its beatmap card with `beatmap` as its stored values. */
function stored(beatmap?: unknown): StudioProject {
  const project = JSON.parse(
    JSON.stringify(loadProject('replay:x', builtinSceneLooks())),
  ) as StudioProject;
  if (beatmap !== undefined) Object.assign(beatmapCard(project.timeline), { beatmap });
  return project;
}

const open = (project: StudioProject) =>
  projectOf(openProject(builtinSceneLooks(), project), DEFAULT_TIMELINE_RULES, FACTS, PLAYER_DIM);

describe('a stored project whose clip has beatmap values', () => {
  it('keeps them', () => {
    const file = stored({ status: 'loved', favourites: 0, rankedDate: '2019-03-05' });
    const { project, origin } = open(file);
    expect(origin).toBe('kept');
    expect(project.timeline).toEqual(file.timeline);
    expect(warn).not.toHaveBeenCalled();
  });

  it('loses only the values that cannot be read', () => {
    const { project, origin } = open(
      stored({
        status: 'cancelled',
        favourites: 12,
        playCount: -1,
        rankedDate: '2019-02-30',
        x: 1,
      }),
    );
    expect(origin).toBe('kept');
    expect(project.timeline).toEqual(stored({ favourites: 12 }).timeline);
    const said = warn.mock.calls.flat().join('\n');
    for (const field of ['status', 'playCount', 'rankedDate', 'x'])
      expect(said).toContain(`\n${field}: `);
    expect(said).not.toContain('favourites');
  });

  it.each([[{}], [null], ['loved'], [[1]], [{ favourites: 'many' }]])(
    'has no set of values when none can be read: %j',
    (values) => {
      const { project, origin } = open(stored(values));
      expect(origin).toBe('kept');
      expect(project.timeline).toEqual(stored().timeline);
    },
  );

  it('reads the values of an element clip one by one too', () => {
    const withElement = (beatmap: unknown): StudioProject => {
      const file = stored();
      Object.assign(elementClipsOf(file.timeline)[0]!, { beatmap });
      return file;
    };
    const { project, origin } = open(withElement({ favourites: 12, playCount: -1 }));
    expect(origin).toBe('kept');
    expect(project.timeline).toEqual(withElement({ favourites: 12 }).timeline);
  });
});
