/**
 * What the timeline's keys and buttons make of the selection (split, delete, link, group…), and
 * what the monitor names a frame of the plan.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout, jobElements } from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import { frameCard, frameName, playTimeOf } from '../src/studio/frame-name.ts';
import {
  deleteSelection,
  groupSelection,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  ungroupSelection,
  unlinkSelection,
} from '../src/studio/timeline/actions.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    presetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

const select = (state: ReturnType<typeof newState>, ...clips: string[]) =>
  state.select({ clips, tracks: [], group: null, unit: null });

describe('the timeline actions of a selection', () => {
  it('split the selected clips and what they are linked to, and say when nothing is selected', () => {
    const state = newState(project());
    splitSelection(state, 15_000, false);
    expect(state.status).toBe('Select a clip to split');
    select(state, 'gameplay-1');
    splitSelection(state, 15_000, false);
    const main = state.timeline.video.find((track) => track.id === 'main')!;
    expect(main.clips.filter((clip) => clip.kind === 'gameplay')).toHaveLength(2);
    // The sound was cut with the picture.
    const sound = state.timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    expect(sound).toHaveLength(2);
    expect(state.undoLabel).not.toBeNull();
  });

  it('disable and delete, with Alt leaving the partner alone', () => {
    const state = newState(project());
    select(state, 'gameplay-1');
    toggleEnabled(state, false);
    const clips = () => state.timeline.video.flatMap((track) => track.clips);
    expect(clips().find((clip) => clip.id === 'gameplay-1')!.disabled).toBe(true);
    toggleEnabled(state, false);
    expect(clips().find((clip) => clip.id === 'gameplay-1')!.disabled).toBe(false);
    deleteSelection(state, false, true);
    expect(clips().some((clip) => clip.id === 'gameplay-1')).toBe(false);
    // Only the picture went: its sound is still there, no longer linked.
    const audio = state.timeline.audio.flatMap((track) => track.clips);
    expect(audio.some((clip) => clip.id === 'gameplay-audio-1')).toBe(true);
    expect(state.timeline.links.some((link) => link.video === 'gameplay-1')).toBe(false);
  });

  it('link and unlink, refusing what is not a pair', () => {
    const state = newState(project());
    select(state, 'gameplay-1');
    unlinkSelection(state);
    expect(state.timeline.links.some((link) => link.video === 'gameplay-1')).toBe(false);
    toggleLink(state);
    expect(state.status).toBe('Select exactly one video clip and one audio clip to link them.');
    select(state, 'gameplay-1', 'gameplay-audio-1');
    toggleLink(state);
    expect(state.timeline.links.some((link) => link.video === 'gameplay-1')).toBe(true);
    toggleLink(state);
    expect(state.timeline.links.some((link) => link.video === 'gameplay-1')).toBe(false);
  });

  it('group tracks, collapse and ungroup them', () => {
    const state = newState(project());
    groupSelection(state);
    expect(state.status).toContain('two or more tracks');
    const loose = state.timeline.video.filter((track) => track.group === null).map((t) => t.id);
    state.edit({ op: 'addTrack', kind: 'video', index: state.timeline.video.length, group: null });
    const added = state.timeline.video.at(-1)!.id;
    state.select({ clips: [], tracks: [loose[0]!, added], group: null, unit: null });
    groupSelection(state);
    const group = state.timeline.groups.at(-1)!;
    expect(state.timeline.video.filter((track) => track.group === group.id)).toHaveLength(2);
    state.select({ clips: [], tracks: [], group: group.id, unit: null });
    toggleCollapse(state);
    expect(state.timeline.groups.find((entry) => entry.id === group.id)!.collapsed).toBe(true);
    // Collapsing is no step of the history.
    expect(state.undoLabel).toContain('Group');
    ungroupSelection(state);
    expect(state.timeline.groups.some((entry) => entry.id === group.id)).toBe(false);
  });
});

describe('the picture of a frame', () => {
  const timeline = newTimeline();
  const input = {
    timeline,
    facts: FACTS,
    preview: true,
    frameMs: 1000 / 60,
    elements: jobElements(defaultLayout(), []),
    offline: new Map<string, string>(),
    resolvedRects: new Map(),
  };
  const at = (ms: number) => framePlanAt(input, ms, ms);

  it('is the card in its time, the play in its, and black where nothing is', () => {
    expect(frameName(at(1000))).toBe('Player card');
    expect(frameCard(at(1000))).toBe('playerCard');
    expect(playTimeOf(at(1000))).toBeNull();
    expect(frameName(at(12_000))).toBe('Gameplay');
    expect(frameCard(at(12_000))).toBeNull();
    expect(playTimeOf(at(12_000))).toBeCloseTo(FACTS.play.start + 2000, 3);
    expect(frameName(at(10_000_000))).toBe('Black (nothing here)');
  });
});
