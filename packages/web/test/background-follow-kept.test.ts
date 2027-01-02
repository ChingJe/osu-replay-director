/**
 * The Follow cursor of a background clip stays with it: through undo and redo, through the file a
 * project is kept and carried in, and when a layout preset is applied (which does not hold it).
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  applyLayoutPresetTracks,
  layoutPresetTracksOf,
} from '@ord/core/edit';
import type { BackgroundClip, EditTimeline } from '@ord/core/edit';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, PLAYER_DIM, loadProject, newState } from './project-fixtures.ts';

const backgrounds = (timeline: EditTimeline): BackgroundClip[] =>
  timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is BackgroundClip => clip.kind === 'background');

/** A project as its file has it. */
const stored = (): StudioProject =>
  JSON.parse(JSON.stringify(loadProject('replay:x', builtinSceneLooks()))) as StudioProject;

const follows = (timeline: EditTimeline): (number | undefined)[] =>
  backgrounds(timeline).map((clip) => clip.follow);

describe('the Follow cursor of a background clip', () => {
  it('is taken back and set again by undo and redo, on that clip alone', () => {
    const state = newState(stored());
    const none = follows(state.timeline);
    expect(none.length).toBeGreaterThan(1);
    const clip = backgrounds(state.timeline)[0]!.id;
    expect(state.edit({ op: 'setClip', clip, patch: { follow: 0.04 }, alone: false }).ok).toBe(
      true,
    );
    expect(follows(state.timeline)).toEqual([0.04, ...none.slice(1)]);
    state.undo();
    expect(follows(state.timeline)).toEqual(none);
    state.redo();
    expect(follows(state.timeline)).toEqual([0.04, ...none.slice(1)]);
  });

  it('is in the project file, and read back from it as it was written', () => {
    const file = stored();
    backgrounds(file.timeline)[0]!.follow = 0.07;
    const { project, origin } = projectOf(
      openProject(builtinSceneLooks(), JSON.parse(JSON.stringify(file)) as unknown),
      DEFAULT_TIMELINE_RULES,
      FACTS,
      PLAYER_DIM,
    );
    expect(origin).toBe('kept');
    expect(project.timeline).toEqual(file.timeline);
  });

  it('is left as each clip has it when a layout preset is applied, which does not hold it', () => {
    const source = stored().timeline;
    for (const clip of backgrounds(source)) clip.follow = 0.09;
    const saved = layoutPresetTracksOf(source, 1000 / 60);
    // The field's name: a leaderboard option has `follow` as its value.
    expect(JSON.stringify(saved)).not.toContain('"follow":');
    const target = stored().timeline;
    backgrounds(target)[0]!.follow = 0.02;
    const { timeline } = applyLayoutPresetTracks(target, saved, { appears: {} });
    expect(follows(timeline)).toEqual(follows(target));
  });
});
