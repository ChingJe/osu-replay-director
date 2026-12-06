/**
 * What the Skin menu of the top bar shows and writes: the skin of the gameplay clips not on a
 * locked track (`Mixed` when they differ), and a choice written to all of them as one step of the
 * project's history. The menu holds no value of its own, and no clip follows another.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { applyEdit, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook } from '@ord/core/edit';
import { skinChoiceEdit, skinChoiceOf } from '../src/project/skin-choice.ts';
import type { StudioProject } from '../src/project/project.ts';
import { editContext, loadProject, newState } from './project-fixtures.ts';

/** A new project's time line cut in two playfield clips, the second one in `skinId`. */
function twoClips(skinId: string): { project: StudioProject; ids: [string, string] } {
  const project = loadProject('k', builtinSceneLooks());
  const [clip] = playfieldClipsOf(project.timeline);
  const split = applyEdit(
    project.timeline,
    { op: 'split', clips: [clip!.id], at: clip!.start + 3000, alone: true },
    editContext(),
  );
  if (!split.ok) throw new Error(split.reason);
  const [first, second] = playfieldClipsOf(split.timeline);
  const set = applyEdit(
    split.timeline,
    { op: 'setPlayfieldLook', clips: [second!.id], patch: { skinId } },
    editContext(),
  );
  if (!set.ok) throw new Error(set.reason);
  return { project: { ...project, timeline: set.timeline }, ids: [first!.id, second!.id] };
}

/** `timeline` with the video track of the playfield clips locked. */
function locked(timeline: EditTimeline, isLocked: boolean): EditTimeline {
  return {
    ...timeline,
    video: timeline.video.map((track) =>
      track.clips.some((clip) => clip.kind === 'playfield')
        ? { ...track, locked: isLocked }
        : track,
    ),
  };
}

const skinsOf = (timeline: EditTimeline): string[] =>
  playfieldClipsOf(timeline).map((clip) => clip.look.skinId);

describe('what the Skin menu shows', () => {
  it('is the skin the gameplay clips share, and Mixed (no skin) when they differ', () => {
    const { project } = twoClips('builtin:clean');
    expect(skinChoiceOf(project.timeline).skinId).toBe('builtin:clean');
    const mixed = twoClips('builtin:flat').project;
    expect(skinChoiceOf(mixed.timeline).skinId).toBeNull();
    expect(skinChoiceOf(mixed.timeline).clips).toHaveLength(2);
  });

  it('leaves out clips on a locked track, and is off when every gameplay clip is locked', () => {
    const { project, ids } = twoClips('builtin:flat');
    // One track holds both clips here, so lock it, then put one clip alone on an open track.
    const all = skinChoiceOf(locked(project.timeline, true));
    expect(all.clips).toEqual([]);
    expect(all.locked).toBe(true);
    expect(skinChoiceOf(locked(project.timeline, false)).locked).toBe(false);
    expect(skinChoiceOf(project.timeline).clips).toEqual(ids);
  });

  it('half-ticks Ignore beatmap skin when the clips differ, and says when a clip draws the beatmap’s skin', () => {
    const { project, ids } = twoClips('builtin:clean');
    const set = applyEdit(
      project.timeline,
      { op: 'setPlayfieldLook', clips: [ids[1]], patch: { ignoreBeatmapSkin: true } },
      editContext(),
    );
    if (!set.ok) throw new Error(set.reason);
    const mixed = skinChoiceOf(set.timeline);
    expect(mixed.ignoreBeatmapSkin).toBeNull();
    expect(mixed.drawsBeatmapSkin).toBe(true);
    const both = applyEdit(
      set.timeline,
      { op: 'setPlayfieldLook', clips: [...ids], patch: { ignoreBeatmapSkin: true } },
      editContext(),
    );
    if (!both.ok) throw new Error(both.reason);
    expect(skinChoiceOf(both.timeline)).toMatchObject({
      ignoreBeatmapSkin: true,
      drawsBeatmapSkin: false,
    });
  });
});

describe('what the Skin menu writes', () => {
  it('is the chosen skin in every gameplay clip, as one step the history takes back at once', () => {
    const { project, ids } = twoClips('builtin:flat');
    const state = newState(project);
    const before = skinsOf(state.timeline);
    expect(before).toEqual(['builtin:clean', 'builtin:flat']);
    const outcome = state.edit(
      skinChoiceEdit(skinChoiceOf(state.timeline), { skinId: 'imported:neon' }),
    );
    expect(outcome.ok).toBe(true);
    expect(skinsOf(state.timeline)).toEqual(['imported:neon', 'imported:neon']);
    expect(skinChoiceOf(state.timeline).skinId).toBe('imported:neon');
    // One step: one undo gives both clips their skins back.
    state.undo();
    expect(skinsOf(state.timeline)).toEqual(before);
    expect(playfieldClipsOf(state.timeline).map((clip) => clip.id)).toEqual(ids);
  });

  it('is labelled as the skin change of several clips', () => {
    const { project } = twoClips('builtin:flat');
    const state = newState(project);
    const outcome = state.edit(
      skinChoiceEdit(skinChoiceOf(state.timeline), { skinId: 'imported:neon' }),
    );
    expect(outcome).toMatchObject({ ok: true, label: 'Change skin of 2 clips' });
  });

  it('does not touch a gameplay clip on a locked track, nor its other values', () => {
    const { project } = twoClips('builtin:flat');
    // The second clip moves to a track of its own, which is then locked.
    const [, second] = playfieldClipsOf(project.timeline);
    const track = project.timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.id === second!.id),
    )!;
    const split: EditTimeline = {
      ...project.timeline,
      video: [
        ...project.timeline.video.map((entry) =>
          entry === track
            ? { ...entry, clips: entry.clips.filter((clip) => clip.id !== second!.id) }
            : entry,
        ),
        { ...track, id: 'locked-track', locked: true, clips: [second!], transitions: [] },
      ],
    };
    const state = newState({ ...project, timeline: split });
    const choice = skinChoiceOf(state.timeline);
    expect(choice.clips).toHaveLength(1);
    const done = state.edit(skinChoiceEdit(choice, { skinId: 'imported:neon' }));
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true });
    const [a, b] = playfieldClipsOf(state.timeline);
    expect(a!.look.skinId).toBe('imported:neon');
    expect(b).toEqual(second);
  });

  it('changes only the clip an Inspector edit names: the other keeps its own skin', () => {
    const { project, ids } = twoClips('builtin:flat');
    const state = newState(project);
    const patch: Partial<PlayfieldLook> = { skinId: 'imported:neon' };
    state.edit({ op: 'setPlayfieldLook', clips: [ids[0]], patch });
    expect(skinsOf(state.timeline)).toEqual(['imported:neon', 'builtin:flat']);
    // Writing every clip is what selecting both and changing the Skin row does: the same project.
    const menu = newState(project);
    menu.edit(skinChoiceEdit(skinChoiceOf(menu.timeline), patch));
    const inspector = newState(project);
    inspector.edit({ op: 'setPlayfieldLook', clips: [...ids], patch });
    expect(JSON.stringify(menu.committed.timeline)).toBe(
      JSON.stringify(inspector.committed.timeline),
    );
  });
});
