import { defaultLayout } from '@ord/core';
import type { PlacedElement, VideoLayout } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, applyEdit } from '@ord/core/edit';
import type { EditTimeline, MediaAudioClip, TimelineEdit } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import {
  commitVideoLoop,
  isLinkedVideoSound,
  soundsOfVideo,
  withVideoLoop,
} from '../src/project/loop-link.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const FILE = 'f'.repeat(64);

/** The default layout with two videos of the user's. */
function layout(): VideoLayout {
  const base = defaultLayout();
  const playfield = base.elements.find((element) => element.type === 'playfield')!;
  const own = (id: string): PlacedElement => ({
    ...playfield,
    id,
    type: 'video',
    styleId: 'video.default',
    options: { file: FILE, audio: 'mix' },
    scenes: ['gameplay'],
  });
  return { elements: [...base.elements, own('custom-1'), own('custom-2')] };
}

const LAYOUT = layout();

/** A time line with each video placed with two sound tracks (a picture and two linked sounds). */
function placed(): EditTimeline {
  const context = {
    facts: FACTS,
    frameMs: 1000 / 60,
    mediaLengths: new Map<string, number>(),
    resolvedRects: new Map(),
  };
  const params = {
    rules: DEFAULT_TIMELINE_RULES,
    gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
  };
  let timeline = newTimeline();
  for (const [elementId, at] of [
    ['custom-1', 100_000],
    ['custom-2', 200_000],
  ] as const) {
    const edit: TimelineEdit = {
      op: 'placeMedia',
      item: {
        kind: 'element',
        elementId,
        inPoint: 0,
        duration: 5000,
        sounds: [{ stream: 0 }, { stream: 1 }],
      },
      at,
      track: null,
      params,
    } as TimelineEdit;
    const result = applyEdit(timeline, LAYOUT, edit, context);
    if (!result.ok) throw new Error(result.reason);
    timeline = result.timeline;
  }
  return timeline;
}

const loops = (timeline: EditTimeline): boolean[] =>
  timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) => (clip.kind === 'media' ? [clip.loop] : [])),
  );

describe('the Loop of a video and of its linked sounds', () => {
  it('finds the sounds linked to the pictures of the video, and no others', () => {
    const timeline = placed();
    const first = soundsOfVideo(timeline, 'custom-1');
    expect(first).toHaveLength(2);
    expect(
      first.every((clip) => clip.source.kind === 'element' && clip.source.elementId === 'custom-1'),
    ).toBe(true);
    expect(soundsOfVideo(timeline, 'custom-2')).toHaveLength(2);
    expect(soundsOfVideo(timeline, 'missing')).toEqual([]);
  });

  it('sets the option and every linked sound of that video, and leaves the other video alone', () => {
    const project = { layout: LAYOUT, timeline: placed() };
    const before = loops(project.timeline);
    expect(before.every((loop) => !loop)).toBe(true);
    const next = withVideoLoop(project, 'custom-1', true);
    expect(next.layout.elements.find((element) => element.id === 'custom-1')!.options.loop).toBe(
      true,
    );
    expect(
      next.layout.elements.find((element) => element.id === 'custom-2')!.options.loop,
    ).not.toBe(true);
    const second = new Set(soundsOfVideo(next.timeline, 'custom-2').map((clip) => clip.id));
    for (const track of next.timeline.audio) {
      for (const clip of track.clips as MediaAudioClip[]) {
        if (second.has(clip.id)) expect(clip.loop).toBe(false);
        else if (clip.kind === 'media') expect(clip.loop).toBe(true);
      }
    }
    // The time line it was made from is unchanged.
    expect(loops(project.timeline)).toEqual(before);
  });

  it('sets every sound of every picture of the video, whichever sound was toggled', () => {
    const base = placed();
    // A second picture of custom-1 with its own linked sound.
    const context = {
      facts: FACTS,
      frameMs: 1000 / 60,
      mediaLengths: new Map<string, number>(),
      resolvedRects: new Map(),
    };
    const more = applyEdit(
      base,
      LAYOUT,
      {
        op: 'placeMedia',
        item: {
          kind: 'element',
          elementId: 'custom-1',
          inPoint: 0,
          duration: 5000,
          sounds: [{ stream: 0 }],
        },
        at: 300_000,
        track: null,
        params: { rules: DEFAULT_TIMELINE_RULES, gameplayBackground: DEFAULT_BACKGROUNDS.gameplay },
      } as TimelineEdit,
      context,
    );
    if (!more.ok) throw new Error(more.reason);
    const timeline = more.timeline;
    const linked = soundsOfVideo(timeline, 'custom-1');
    expect(linked).toHaveLength(3);
    const next = withVideoLoop({ layout: LAYOUT, timeline }, 'custom-1', true);
    expect(soundsOfVideo(next.timeline, 'custom-1').map((clip) => clip.loop)).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('tells a sound linked to a picture of its element from one that is not', () => {
    const timeline = placed();
    const [one] = soundsOfVideo(timeline, 'custom-1');
    expect(isLinkedVideoSound(timeline, one!)).toBe(true);
    const unlinked = structuredClone(timeline);
    unlinked.links = [];
    expect(isLinkedVideoSound(unlinked, one!)).toBe(false);
  });
});

/** A state over `timeline` that records what is committed and said. */
function stateOver(timeline: EditTimeline) {
  const calls = { commits: [] as unknown[], said: [] as (string | null)[] };
  const state = {
    layout: LAYOUT,
    timeline,
    project: { layout: LAYOUT, timeline },
    commit: (next: unknown) => calls.commits.push(next),
    say: (message: string | null) => calls.said.push(message),
  } as unknown as StudioState;
  return { state, calls };
}

describe('committing the Loop of a video', () => {
  it('changes nothing and says so when a picture of the video is on a locked track', () => {
    const timeline = placed();
    const track = timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.kind === 'element' && clip.elementId === 'custom-1'),
    )!;
    track.locked = true;
    const { state, calls } = stateOver(timeline);
    commitVideoLoop(state, 'custom-1', true);
    expect(calls.commits).toEqual([]);
    expect(calls.said).toHaveLength(1);
  });

  it('changes nothing and says so when a linked sound is on a locked track', () => {
    const timeline = placed();
    const ids = new Set(soundsOfVideo(timeline, 'custom-1').map((clip) => clip.id));
    timeline.audio.find((entry) => entry.clips.some((clip) => ids.has(clip.id)))!.locked = true;
    const { state, calls } = stateOver(timeline);
    commitVideoLoop(state, 'custom-1', true);
    expect(calls.commits).toEqual([]);
    expect(calls.said).toHaveLength(1);
  });

  it('commits when nothing is locked', () => {
    const { state, calls } = stateOver(placed());
    commitVideoLoop(state, 'custom-1', true);
    expect(calls.commits).toHaveLength(1);
    expect(calls.said).toEqual([]);
  });
});
