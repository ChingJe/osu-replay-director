/**
 * What the timeline's keys and buttons make of the selection (split, delete, link, group…), and
 * what the monitor names a frame of the plan.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout, jobElements } from '@ord/core';
import { framePlanAt, linkOf } from '@ord/core/edit';
import { frameCard, frameName, playTimeOf } from '../src/studio/frame-name.ts';
import {
  deleteSelection,
  groupSelection,
  groupsActedOn,
  linkSelection,
  setGroupsFlag,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  ungroupSelection,
  unlinkSelection,
} from '../src/studio/timeline/actions.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

const select = (state: ReturnType<typeof newState>, ...clips: string[]) =>
  state.select({ clips, tracks: [], groups: [], unit: null });

describe('the timeline actions of a selection', () => {
  it('split the selected clips and what they are linked to, and cut every unlocked track when nothing is selected', () => {
    const state = newState(project());
    splitSelection(state, 15_000, false);
    expect(state.status).toMatch(/^Cut \d+ tracks? at 15\.00 s/);
    expect(state.undoLabel).toMatch(/^Cut /);
    state.undo();
    select(state, 'playfield-1');
    splitSelection(state, 15_000, false);
    const main = state.timeline.video.find((track) => track.id === 'playfield')!;
    expect(main.clips.filter((clip) => clip.kind === 'playfield')).toHaveLength(2);
    // The sound was cut with the picture.
    const sound = state.timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    expect(sound).toHaveLength(2);
    expect(state.undoLabel).not.toBeNull();
  });

  it('disable and delete, with Alt leaving the partner alone', () => {
    const state = newState(project());
    select(state, 'playfield-1');
    toggleEnabled(state, false);
    const clips = () => state.timeline.video.flatMap((track) => track.clips);
    expect(clips().find((clip) => clip.id === 'playfield-1')!.disabled).toBe(true);
    toggleEnabled(state, false);
    expect(clips().find((clip) => clip.id === 'playfield-1')!.disabled).toBe(false);
    deleteSelection(state, false, true);
    expect(clips().some((clip) => clip.id === 'playfield-1')).toBe(false);
    // Only the picture went: its sound is still there, no longer linked.
    const audio = state.timeline.audio.flatMap((track) => track.clips);
    expect(audio.some((clip) => clip.id === 'gameplay-audio-1')).toBe(true);
    expect(linkOf(state.timeline, 'playfield-1')).toBeUndefined();
  });

  it('link and unlink, refusing a single clip', () => {
    const state = newState(project());
    select(state, 'playfield-1');
    unlinkSelection(state);
    expect(linkOf(state.timeline, 'playfield-1')).toBeUndefined();
    toggleLink(state);
    expect(state.status).toBe('Select two or more clips to link them.');
    select(state, 'playfield-1', 'gameplay-audio-1');
    toggleLink(state);
    expect(linkOf(state.timeline, 'playfield-1')).toBeDefined();
    toggleLink(state);
    expect(linkOf(state.timeline, 'playfield-1')).toBeUndefined();
  });

  it('link any number of clips, video and audio, and take some out of the link again', () => {
    const state = newState(project());
    const ids = [
      ...state.timeline.video.flatMap((track) => track.clips),
      ...state.timeline.audio.flatMap((track) => track.clips),
    ].map((clip) => clip.id);
    const six = ids.slice(0, 6);
    expect(six).toHaveLength(6);
    // Take them out of what they are linked to, then link them as one.
    select(state, ...six);
    unlinkSelection(state);
    linkSelection(state);
    expect(linkOf(state.timeline, six[0]!)!.clips).toEqual([...six].sort());
    // One of them leaves the link; the five others stay linked.
    select(state, six[0]!);
    unlinkSelection(state);
    expect(linkOf(state.timeline, six[0]!)).toBeUndefined();
    expect(linkOf(state.timeline, six[1]!)!.clips).toEqual(six.slice(1).sort());
  });

  it('Ctrl+L on a mixed selection links everything; it unlinks only when all are linked', () => {
    const state = newState(project());
    const ids = [
      ...state.timeline.video.flatMap((track) => track.clips),
      ...state.timeline.audio.flatMap((track) => track.clips),
    ].map((clip) => clip.id);
    const [a, b, c] = ids as [string, string, string];
    select(state, a, b, c);
    state.edit({ op: 'unlink', clips: [a, b, c] });
    select(state, a, b);
    linkSelection(state);
    expect(linkOf(state.timeline, c)).toBeUndefined();
    select(state, a, b, c);
    toggleLink(state);
    expect(linkOf(state.timeline, a)!.clips).toEqual([a, b, c].sort());
    // Everything selected is linked now: the key unlinks.
    toggleLink(state);
    expect(linkOf(state.timeline, a)).toBeUndefined();
    expect(linkOf(state.timeline, c)).toBeUndefined();
  });

  it('group tracks, collapse and ungroup them', () => {
    const state = newState(project());
    groupSelection(state);
    expect(state.status).toContain('two or more tracks');
    const loose = state.timeline.video.filter((track) => track.group === null).map((t) => t.id);
    state.edit({ op: 'addTrack', kind: 'video', index: state.timeline.video.length, group: null });
    const added = state.timeline.video.at(-1)!.id;
    state.select({ clips: [], tracks: [loose[0]!, added], groups: [], unit: null });
    groupSelection(state);
    const group = state.timeline.groups.at(-1)!;
    expect(state.timeline.video.filter((track) => track.group === group.id)).toHaveLength(2);
    state.select({ clips: [], tracks: [], groups: [group.id], unit: null });
    toggleCollapse(state);
    expect(state.timeline.groups.find((entry) => entry.id === group.id)!.collapsed).toBe(true);
    // Collapsing is no step of the history.
    expect(state.undoLabel).toContain('Group');
    ungroupSelection(state);
    expect(state.timeline.groups.some((entry) => entry.id === group.id)).toBe(false);
  });
});

describe('several group rows selected', () => {
  it('collapses and expands all of them with the collapse key, together', () => {
    const { state, ids } = twoGroups();
    const collapsed = (id: string) => state.timeline.groups.find((g) => g.id === id)!.collapsed;
    toggleCollapse(state);
    expect(ids.map(collapsed)).toEqual([true, true]);
    toggleCollapse(state);
    expect(ids.map(collapsed)).toEqual([false, false]);
    // A mixed selection ends up alike: collapsed unless all were collapsed.
    state.edit({ op: 'setGroup', group: ids[0]!, patch: { collapsed: true } });
    state.select({ groups: ids });
    toggleCollapse(state);
    expect(ids.map(collapsed)).toEqual([true, true]);
  });

  it('takes the flag of all of them in one undo step', () => {
    const { state, ids } = twoGroups();
    setGroupsFlag(state, ids, 'locked', true);
    state.undo();
    for (const id of ids) {
      expect(state.timeline.groups.find((g) => g.id === id)!.locked).toBe(false);
    }
  });

  it('refuses the deletion of all when one of them is locked, with the reason, and deletes none', () => {
    const { state, ids } = twoGroups();
    setGroupsFlag(state, [ids[1]!], 'locked', true);
    state.select({ groups: ids });
    const before = state.timeline;
    deleteSelection(state, false, false);
    expect(state.timeline).toBe(before);
    expect(state.status).toMatch(/locked/i);
    expect(state.selected.groups).toEqual(ids);
  });

  /** A time line with two groups of two new video tracks each; returns their ids. */
  function twoGroups() {
    const state = newState(project());
    const ids: string[] = [];
    for (const name of ['One', 'Two']) {
      for (let i = 0; i < 2; i += 1) {
        state.edit({
          op: 'addTrack',
          kind: 'video',
          index: state.timeline.video.length,
          group: null,
        });
      }
      const tracks = state.timeline.video.slice(-2).map((t) => t.id);
      state.edit({ op: 'group', tracks, name });
      ids.push(state.timeline.groups.at(-1)!.id);
    }
    state.select({ groups: ids });
    return { state, ids };
  }

  it('keeps both selected, and a plain select of one leaves only it', () => {
    const { state, ids } = twoGroups();
    expect(state.selected.groups).toEqual(ids);
    state.select({ groups: [ids[0]!] });
    expect(state.selected.groups).toEqual([ids[0]]);
  });

  it('deletes all of them with their tracks in one step', () => {
    const { state, ids } = twoGroups();
    const tracks = state.timeline.video.length;
    deleteSelection(state, false, false);
    expect(state.timeline.groups.some((group) => ids.includes(group.id))).toBe(false);
    expect(state.timeline.video).toHaveLength(tracks - 4);
    expect(state.selected.groups).toEqual([]);
    state.undo();
    expect(state.timeline.video).toHaveLength(tracks);
    expect(ids.every((id) => state.timeline.groups.some((group) => group.id === id))).toBe(true);
  });

  it('dissolves all of them, keeping the tracks', () => {
    const { state, ids } = twoGroups();
    const tracks = state.timeline.video.length;
    ungroupSelection(state);
    expect(state.timeline.groups.some((group) => ids.includes(group.id))).toBe(false);
    expect(state.timeline.video).toHaveLength(tracks);
  });

  it('locks, hides and disables them together, a flag at a time', () => {
    const { state, ids } = twoGroups();
    setGroupsFlag(state, ids, 'locked', true);
    setGroupsFlag(state, ids, 'hidden', true);
    setGroupsFlag(state, ids, 'disabled', true);
    // The rows stay selected together (an edit would otherwise select the first alone).
    expect(state.selected.groups).toEqual(ids);
    for (const id of ids) {
      expect(state.timeline.groups.find((group) => group.id === id)).toMatchObject({
        locked: true,
        hidden: true,
        disabled: true,
      });
    }
    setGroupsFlag(state, ids, 'disabled', false);
    expect(state.timeline.groups.find((group) => group.id === ids[1])!).toMatchObject({
      disabled: false,
      hidden: true,
    });
  });

  it('leaves out the groups a flag does not belong to (mute is for sound)', () => {
    const { state, ids } = twoGroups();
    const before = state.timeline;
    setGroupsFlag(state, ids, 'muted', true);
    expect(state.timeline).toBe(before);
  });

  it('acts on all of them from the switch of any, and on one alone when it is not selected', () => {
    const { state, ids } = twoGroups();
    expect(groupsActedOn(state, ids[1]!)).toEqual(ids);
    expect(groupsActedOn(state, 'other')).toEqual(['other']);
    state.select({ groups: [ids[0]!] });
    expect(groupsActedOn(state, ids[0]!)).toEqual([ids[0]]);
  });

  it('drops a group that an undo took away from the selection', () => {
    const { state, ids } = twoGroups();
    // The last step made the second group.
    state.undo();
    expect(state.timeline.groups.some((group) => group.id === ids[1])).toBe(false);
    expect(state.selected.groups).toEqual([ids[0]]);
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
    range: null,
  };
  const at = (ms: number) => framePlanAt(input, ms, ms);

  it('is the card in its time, the play in its, and black where nothing is', () => {
    expect(frameName(at(1000))).toBe('Player card');
    expect(frameCard(at(1000))).toBe('playerCard');
    expect(playTimeOf(at(1000))).toBeNull();
    expect(frameName(at(12_000))).toBe('Playfield');
    expect(frameCard(at(12_000))).toBeNull();
    expect(playTimeOf(at(12_000))).toBeCloseTo(FACTS.play.start + 2000, 3);
    expect(frameName(at(10_000_000))).toBe('Black (nothing here)');
  });
});
