/**
 * What the timeline's keys and buttons make of the selection (split, delete, link, group…), and
 * what the monitor names a frame of the plan.
 */
import { CLASSIC_THEME } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { framePlanAt, linkOf, onePlay } from '@ord/core/edit';
import type { FramePlan } from '@ord/core/edit';
import { frameCard, frameName, playTimeOf } from '../src/studio/monitor/frame-name.ts';
import {
  deleteSelection,
  groupSelection,
  linkSelection,
  selectGroupClips,
  setGroupFlag,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  ungroupSelection,
  unlinkSelection,
} from '../src/studio/timeline/actions.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const select = (state: ReturnType<typeof newState>, ...clips: string[]) =>
  state.select({ clips, tracks: [] });

describe('the timeline actions of a selection', () => {
  it('split the selected clips and what they are linked to, and cut nothing when nothing is selected', () => {
    const state = newState(project());
    const before = JSON.stringify(state.timeline);
    splitSelection(state, 15_000, false);
    expect(state.status).toBe('Nothing is selected');
    expect(state.undoLabel).toBeNull();
    expect(JSON.stringify(state.timeline)).toBe(before);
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
    state.select({ clips: [], tracks: [loose[0]!, added] });
    groupSelection(state);
    const group = state.timeline.groups.at(-1)!;
    expect(state.timeline.video.filter((track) => track.group === group.id)).toHaveLength(2);
    // The new group's tracks are selected.
    expect(state.selected.tracks).toHaveLength(2);
    toggleCollapse(state);
    expect(state.timeline.groups.find((entry) => entry.id === group.id)!.collapsed).toBe(true);
    // Collapsing is no step of the history.
    expect(state.undoLabel).toContain('Group');
    ungroupSelection(state);
    expect(state.timeline.groups.some((entry) => entry.id === group.id)).toBe(false);
  });
});

describe('a group row', () => {
  /** A time line with two groups of the clips of the playfield and the cards, each in two new tracks. */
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
    // Two clips on each of the four tracks.
    const members = (group: string) =>
      state.timeline.video.filter((track) => track.group === group);
    let n = 0;
    for (const group of ids) {
      for (const track of members(group)) {
        for (const start of [1000, 5000]) {
          const result = state.edit({
            op: 'addClip',
            track: track.id,
            clip: {
              kind: 'element',
              start: start + n * 10,
              disabled: false,
              name: null,
              fadeInMs: 0,
              fadeOutMs: 0,
              type: 'pp',
              styleId: 'builtin:pp.classic',
              options: {},
              theme: CLASSIC_THEME,
              anchor: 'auto',
              duration: 2000,
              replay: null,
              media: { inPoint: 0, speed: 1 },
              transform: {
                rect: null,
                position: { value: [0, 0], keys: [] },
                scale: { value: 1, keys: [] },
                rotation: { value: 0, keys: [] },
                opacity: { value: 1, keys: [] },
                crop: { value: [0, 0, 0, 0], keys: [] },
              },
            },
          });
          expect(result.ok).toBe(true);
        }
        n += 1;
      }
    }
    const clipsOf = (group: string) => members(group).flatMap((t) => t.clips.map((c) => c.id));
    return { state, ids, clipsOf };
  }

  it('selects every clip on its tracks when it is clicked, and nothing else', () => {
    const { state, ids, clipsOf } = twoGroups();
    select(state, 'playfield-1');
    selectGroupClips(state, ids[0]!, false);
    expect(state.selected.clips).toEqual(clipsOf(ids[0]!));
    expect(state.selected.clips).toHaveLength(4);
    expect(state.selected.tracks).toEqual([]);
    // Another group row replaces the selection.
    selectGroupClips(state, ids[1]!, false);
    expect(state.selected.clips).toEqual(clipsOf(ids[1]!));
  });

  it('adds its clips with Ctrl, and takes them out when all of them are selected', () => {
    const { state, ids, clipsOf } = twoGroups();
    selectGroupClips(state, ids[0]!, false);
    selectGroupClips(state, ids[1]!, true);
    expect([...state.selected.clips].sort()).toEqual(
      [...clipsOf(ids[0]!), ...clipsOf(ids[1]!)].sort(),
    );
    selectGroupClips(state, ids[0]!, true);
    expect(state.selected.clips).toEqual(clipsOf(ids[1]!));
    // One member left out: Ctrl adds the missing one back instead of taking the rest out.
    const one = clipsOf(ids[1]!)[0]!;
    state.select({ clips: state.selected.clips.filter((id) => id !== one) });
    selectGroupClips(state, ids[1]!, true);
    expect([...state.selected.clips].sort()).toEqual([...clipsOf(ids[1]!)].sort());
  });

  it('is an ordinary selection afterwards: edits take the clips like any other', () => {
    const { state, ids, clipsOf } = twoGroups();
    selectGroupClips(state, ids[0]!, false);
    deleteSelection(state, false, false);
    expect(clipsOf(ids[0]!)).toEqual([]);
    expect(clipsOf(ids[1]!)).toHaveLength(4);
    state.undo();
    expect(clipsOf(ids[0]!)).toHaveLength(4);
  });

  it('collapses and expands, which is no step of the history', () => {
    const { state, ids } = twoGroups();
    const collapsed = (id: string) => state.timeline.groups.find((g) => g.id === id)!.collapsed;
    const undo = state.undoLabel;
    toggleCollapse(state, ids[0]!);
    expect(collapsed(ids[0]!)).toBe(true);
    expect(collapsed(ids[1]!)).toBe(false);
    expect(state.undoLabel).toBe(undo);
    toggleCollapse(state, ids[0]!);
    expect(collapsed(ids[0]!)).toBe(false);
  });

  it('collapses the group of the selected clips when none is named', () => {
    const { state, ids, clipsOf } = twoGroups();
    select(state, clipsOf(ids[1]!)[0]!);
    toggleCollapse(state);
    expect(state.timeline.groups.find((g) => g.id === ids[1])!.collapsed).toBe(true);
  });

  it('skips the clips on locked member tracks when clicked, so the rest can be dragged', () => {
    const { state, ids, clipsOf } = twoGroups();
    const locked = state.timeline.video.find((track) => track.group === ids[0])!;
    state.edit({ op: 'setTrack', track: locked.id, patch: { locked: true } });
    const open = state.timeline.video
      .filter((track) => track.group === ids[0] && !track.locked)
      .flatMap((track) => track.clips.map((clip) => clip.id));
    expect(open.length).toBe(clipsOf(ids[0]!).length - 2);
    selectGroupClips(state, ids[0]!, false);
    expect(state.selected.clips).toEqual(open);
    // Ctrl does the same: it adds what is selectable, and takes the same out.
    selectGroupClips(state, ids[0]!, true);
    expect(state.selected.clips).toEqual([]);
  });

  it('sets a flag on every member track in one undo step', () => {
    const { state, ids } = twoGroups();
    const members = (group: string) => state.timeline.video.filter((t) => t.group === group);
    setGroupFlag(state, ids[0]!, 'locked', true);
    expect(members(ids[0]!).map((t) => t.locked)).toEqual([true, true]);
    expect(members(ids[1]!).map((t) => t.locked)).toEqual([false, false]);
    setGroupFlag(state, ids[0]!, 'disabled', true);
    expect(members(ids[0]!)).toMatchObject([
      { locked: true, disabled: true },
      { locked: true, disabled: true },
    ]);
    state.undo();
    state.undo();
    state.undo();
    expect(members(ids[0]!).map((t) => t.locked)).toEqual([false, false]);
    // The group itself keeps no flag.
    expect(Object.keys(state.timeline.groups.find((g) => g.id === ids[0])!).sort()).toEqual([
      'collapsed',
      'id',
      'kind',
      'name',
    ]);
  });

  it('does not set a flag its kind does not have (mute is for sound)', () => {
    const { state, ids } = twoGroups();
    const before = state.timeline;
    setGroupFlag(state, ids[0]!, 'muted', true);
    expect(state.timeline).toBe(before);
    expect(state.status).toMatch(/mute/i);
  });

  it('dissolves with Ungroup, keeping the tracks and the clips', () => {
    const { state, ids, clipsOf } = twoGroups();
    const tracks = state.timeline.video.length;
    ungroupSelection(state, ids[0]!);
    expect(state.timeline.groups.some((group) => group.id === ids[0])).toBe(false);
    expect(state.timeline.video).toHaveLength(tracks);
    expect(clipsOf(ids[1]!)).toHaveLength(4);
  });

  it('drops a group that an undo took away: its clips are no selection', () => {
    const { state, ids, clipsOf } = twoGroups();
    const clips = clipsOf(ids[1]!);
    selectGroupClips(state, ids[1]!, false);
    // The last steps added the clips of the second group.
    for (let i = 0; i < clips.length; i += 1) state.undo();
    expect(state.selected.clips).toEqual([]);
  });
});

describe('the picture of a frame', () => {
  const timeline = newTimeline();
  const input = {
    timeline,
    facts: onePlay(FACTS),
    preview: true,
    frameMs: 1000 / 60,
    offline: new Map<string, string>(),
    resolvedRects: new Map(),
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

  it.each([1, 2] as const)('names the play that goes on once play %i has failed', (failed) => {
    const play = (of: 1 | 2) => ({ kind: 'play', play: of });
    const fail = { kind: 'fail', play: failed };
    const name = (...layers: unknown[]) => frameName({ layers } as unknown as FramePlan);
    const going = play(failed === 1 ? 2 : 1);
    expect(name(fail, going)).toBe('Playfield');
    expect(name(going, fail)).toBe('Playfield');
    expect(name(fail, { ...fail, play: failed === 1 ? 2 : 1 })).toBe('Failure');
    expect(name(play(failed), fail)).toBe('Failure');
  });
});
