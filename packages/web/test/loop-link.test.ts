import { builtinSceneChoices } from '@ord/core';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_TIMELINE_RULES,
  applyEdit,
  elementClipsOf,
} from '@ord/core/edit';
import type { EditTimeline, ElementClip, MediaAudioClip, TimelineEdit } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { linkedVideoOf } from '@ord/core/edit';
import { commitSoundLoop } from '../src/project/loop-link.ts';
import { project as projectOver } from './monitor-fixtures.ts';
import { editContext, newState, newTimeline } from './project-fixtures.ts';

const FILE = { sha256: 'f'.repeat(64), type: 'mp4' as const, name: 'clip.mp4' };

/** A time line with two videos of one file, each placed with two sound tracks (two linked sounds). */
function placed(): EditTimeline {
  const params = {
    rules: DEFAULT_TIMELINE_RULES,
    cards: builtinSceneChoices(),
    gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
  };
  let timeline = newTimeline();
  for (const at of [100_000, 200_000]) {
    const edit: TimelineEdit = {
      op: 'placeMedia',
      item: {
        kind: 'video',
        asset: FILE,
        inPoint: 0,
        duration: 5000,
        sounds: [{ stream: 0 }, { stream: 1 }],
      },
      at,
      track: null,
      params,
    };
    const result = applyEdit(timeline, edit, editContext());
    if (!result.ok) throw new Error(result.reason);
    timeline = result.timeline;
  }
  return timeline;
}

const sounds = (timeline: EditTimeline): MediaAudioClip[] =>
  timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) => (clip.kind === 'media' ? [clip] : [])),
  );
const videos = (timeline: EditTimeline): ElementClip[] =>
  elementClipsOf(timeline).filter((clip) => clip.type === 'video');

describe('the video a sound is linked to', () => {
  it('finds the video clip of a sound linked to it, and no other', () => {
    const timeline = placed();
    const [first, second] = videos(timeline);
    expect(first!.start).toBeLessThan(second!.start);
    const [one, two, three, four] = sounds(timeline).sort((a, b) => a.start - b.start);
    expect(linkedVideoOf(timeline, one!)?.id).toBe(first!.id);
    expect(linkedVideoOf(timeline, two!)?.id).toBe(first!.id);
    expect(linkedVideoOf(timeline, three!)?.id).toBe(second!.id);
    expect(linkedVideoOf(timeline, four!)?.id).toBe(second!.id);
  });

  it('finds none for a sound that is not linked, or that plays another file than the video', () => {
    const timeline = placed();
    const [sound] = sounds(timeline);
    const unlinked = structuredClone(timeline);
    unlinked.links = [];
    expect(linkedVideoOf(unlinked, sound!)).toBeNull();
    const other = structuredClone(timeline);
    const copy = sounds(other).find((clip) => clip.id === sound!.id)!;
    copy.source = { kind: 'asset', asset: { ...FILE, sha256: 'e'.repeat(64) } };
    expect(linkedVideoOf(other, copy)).toBeNull();
  });
});

describe('committing the Loop of a video', () => {
  it('sets the option and every linked sound of that video as one step, and leaves the other video alone', () => {
    const timeline = placed();
    const state = newState(projectOver(timeline));
    const [first, second] = videos(timeline);
    commitSoundLoop(state, first!, true);
    const next = state.timeline;
    const byId = (id: string) => videos(next).find((clip) => clip.id === id)!;
    expect(byId(first!.id).options.loop).toBe(true);
    expect(byId(second!.id).options.loop).not.toBe(true);
    const own = new Set(
      sounds(timeline)
        .filter((clip) => linkedVideoOf(timeline, clip)?.id === first!.id)
        .map((clip) => clip.id),
    );
    expect(own.size).toBe(2);
    for (const clip of sounds(next)) expect(clip.loop).toBe(own.has(clip.id));
    // One step: a single undo brings every loop back.
    state.undo();
    expect(sounds(state.timeline).every((clip) => !clip.loop)).toBe(true);
    expect(videos(state.timeline).every((clip) => clip.options.loop !== true)).toBe(true);
  });

  it('sets every sound of the video clip, whichever of its sounds was toggled', () => {
    const timeline = placed();
    const state = newState(projectOver(timeline));
    const [first] = videos(timeline);
    commitSoundLoop(state, first!, true);
    const loud = sounds(state.timeline).filter(
      (clip) => linkedVideoOf(state.timeline, clip)?.id === first!.id,
    );
    expect(loud.map((clip) => clip.loop)).toEqual([true, true]);
  });

  it('changes nothing and says so when the video is on a locked track', () => {
    const timeline = placed();
    const [first] = videos(timeline);
    timeline.video.find((track) => track.clips.some((clip) => clip.id === first!.id))!.locked =
      true;
    const state = newState(projectOver(timeline));
    commitSoundLoop(state, first!, true);
    expect(state.undoLabel).toBeNull();
    expect(state.status).not.toBeNull();
    expect(sounds(state.timeline).every((clip) => !clip.loop)).toBe(true);
  });

  it('changes nothing and says so when a linked sound is on a locked track', () => {
    const timeline = placed();
    const [first] = videos(timeline);
    const ids = new Set(
      sounds(timeline)
        .filter((clip) => linkedVideoOf(timeline, clip)?.id === first!.id)
        .map((clip) => clip.id),
    );
    timeline.audio.find((track) => track.clips.some((clip) => ids.has(clip.id)))!.locked = true;
    const state = newState(projectOver(timeline));
    commitSoundLoop(state, first!, true);
    expect(state.undoLabel).toBeNull();
    expect(state.status).not.toBeNull();
    expect(videos(state.timeline).every((clip) => clip.options.loop !== true)).toBe(true);
  });
});
