/**
 * Applying a layout preset's tracks to a project that exists: a layout preset that holds more
 * clips than a time line may have is applied as far as it fits, with a note of how many clips were
 * left out and a time line that still passes its checks; and the folders of the element tracks
 * come back with them (the Widgets folder, from a layout preset saved with its tracks, over a
 * project that had lost the widgets).
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks } from '@ord/core';
import { EDIT_LIMITS, editTimelineProblem } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { crowdedLayoutPreset } from '../../../test-support/layout-presets.ts';
import { projectFromParts, currentParts } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, loadProject, newState, projectMemory } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();
const FRAME_MS = 1000 / 60;
function project(): StudioProject {
  return { ...loadProject('replay:1', SCENES, projectMemory()), auto: DEFAULT_PREFS.auto };
}

const clipCount = (timeline: EditTimeline): number =>
  [...timeline.video, ...timeline.audio].reduce((sum, track) => sum + track.clips.length, 0);

describe('a layout preset with more clips than a time line may have', () => {
  it('applies what fits, says how many clips were left out, and leaves a valid time line', () => {
    const base = project();
    const notes: string[] = [];
    const change = projectFromParts(
      crowdedLayoutPreset().parts,
      base,
      DEFAULT_PREFS,
      newState(base).editContext(),
      (note) => notes.push(note),
    );
    expect(clipCount(change.timeline!)).toBeLessThanOrEqual(EDIT_LIMITS.clips);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^\d+ clips were left out: the time line has no room for them$/);
    expect(editTimelineProblem(change.timeline, { looks: 'stored', assets: [] })).toBeNull();
  });
});

describe('the folders of the element tracks of a layout preset', () => {
  it('come back with their tracks: the Widgets folder after the widgets were taken away', () => {
    const base = project();
    const prefs = DEFAULT_PREFS;
    const context = () => newState(base).editContext();
    const apply = (parts: Parameters<typeof projectFromParts>[0], over: StudioProject) => ({
      ...over,
      ...projectFromParts(parts, over, prefs, context()),
    });
    const showcase = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
    const noHud = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:no-hud')!;

    const first = apply(showcase.parts, base);
    // The countdown is the beatmap's own element, which No HUD keeps: it is not one of the widgets
    // that go and come back.
    const inWidgets = (timeline: EditTimeline): string[] =>
      timeline.video
        .filter((track) => track.group === 'widgets' && track.id !== 'countdown')
        .map((track) => track.id);
    const widgets = inWidgets(first.timeline);
    expect(widgets.length).toBeGreaterThan(1);

    // The look saved with its tracks, then No HUD applied over it: the widgets and their folder go.
    const saved = currentParts({
      project: first,
      prefs,
      skinName: null,
      rules: { base: prefs.export.timeline, failed: false },
      frameMs: FRAME_MS,
    });
    const without = apply(noHud.parts, first);
    expect(without.timeline.groups.some((group) => group.id === 'widgets')).toBe(false);
    const left = widgets.filter((id) => without.timeline.video.some((track) => track.id === id));
    expect(left).toEqual([]);

    // The saved layout preset applied over it brings the widget tracks back, in their folder.
    const back = apply(saved, without);
    expect(inWidgets(back.timeline)).toEqual(widgets);
    expect(back.timeline.groups.find((group) => group.id === 'widgets')).toMatchObject({
      name: 'Widgets',
      collapsed: true,
    });
  });
});
