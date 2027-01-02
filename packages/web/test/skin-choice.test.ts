/**
 * What the Skin menu of the top bar shows and writes: the skin of the gameplay clips not on a
 * locked track (`Mixed` when they differ), and a choice written to all of them as one step of the
 * project's history. The menu holds no value of its own, and no clip follows another.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks, withThumbnailSkin } from '@ord/core';
import { applyEdit, clipSkinOf, playfieldClipsOf, skinClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook } from '@ord/core/edit';
import { skinChoiceEdit, skinChoiceOf } from '../src/project/skin-choice.ts';
import type { SkinChoicePatch } from '../src/project/skin-choice.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { editContext, loadProject, newState } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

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
    expect(skinChoiceOf(project.timeline, BUILTIN_STYLES).skinId).toBe('builtin:clean');
    const mixed = twoClips('builtin:flat').project;
    expect(skinChoiceOf(mixed.timeline, BUILTIN_STYLES).skinId).toBeNull();
    expect(skinChoiceOf(mixed.timeline, BUILTIN_STYLES).clips).toHaveLength(2);
  });

  it('leaves out clips on a locked track, and is off when every gameplay clip is locked', () => {
    const { project, ids } = twoClips('builtin:flat');
    // One track holds both clips here, so lock it, then put one clip alone on an open track.
    const all = skinChoiceOf(locked(project.timeline, true), BUILTIN_STYLES);
    expect(all.clips).toEqual([]);
    expect(all.locked).toBe(true);
    expect(skinChoiceOf(locked(project.timeline, false), BUILTIN_STYLES).locked).toBe(false);
    expect(skinChoiceOf(project.timeline, BUILTIN_STYLES).clips).toEqual(ids);
  });

  it('half-ticks Ignore beatmap skin when the clips differ, and says when a clip draws the beatmap’s skin', () => {
    const { project, ids } = twoClips('builtin:clean');
    const set = applyEdit(
      project.timeline,
      { op: 'setPlayfieldLook', clips: [ids[1]], patch: { ignoreBeatmapSkin: false } },
      editContext(),
    );
    if (!set.ok) throw new Error(set.reason);
    const mixed = skinChoiceOf(set.timeline, BUILTIN_STYLES);
    expect(mixed.ignoreBeatmapSkin).toBeNull();
    expect(mixed.drawsBeatmapSkin).toBe(true);
    const both = applyEdit(
      set.timeline,
      {
        op: 'setClipSkin',
        clips: [...skinChoiceOf(set.timeline, BUILTIN_STYLES).skinClips],
        ignoreBeatmapSkin: true,
      },
      editContext(),
    );
    if (!both.ok) throw new Error(both.reason);
    expect(skinChoiceOf(both.timeline, BUILTIN_STYLES)).toMatchObject({
      ignoreBeatmapSkin: true,
      drawsBeatmapSkin: false,
    });
  });

  it('shows Ignore beatmap skin over every clip the menu writes that has the switch', () => {
    const project = wholeProject();
    const choice = skinChoiceOf(project.timeline, BUILTIN_STYLES);
    expect(choice.ignoreBeatmapSkin).toBe(true);
    // Every gameplay clip draws the beatmap's skin, but the failure effect ignores it: half-ticked.
    const playfields = playfieldClipsOf(project.timeline).map((clip) => clip.id);
    const some = applyEdit(
      project.timeline,
      { op: 'setClipSkin', clips: playfields, ignoreBeatmapSkin: false },
      editContext(),
    );
    if (!some.ok) throw new Error(some.reason);
    const mixed = skinChoiceOf(some.timeline, BUILTIN_STYLES);
    expect(mixed.ignoreBeatmapSkin).toBeNull();
    // The skin shown stays the gameplay clips'.
    expect(mixed.skinId).toBe('builtin:clean');
    // A game sound clip has no switch, so it does not make the state differ.
    const all = applyEdit(
      some.timeline,
      { op: 'setClipSkin', clips: [...mixed.skinClips], ignoreBeatmapSkin: true },
      editContext(),
    );
    if (!all.ok) throw new Error(all.reason);
    expect(skinChoiceOf(all.timeline, BUILTIN_STYLES).ignoreBeatmapSkin).toBe(true);
  });
});

/** What the menu does for `patch` in `state`: the edits and what else of the project they change, as one step. */
function choose(state: StudioState, patch: SkinChoicePatch) {
  const change = skinChoiceEdit(
    skinChoiceOf(state.timeline, BUILTIN_STYLES),
    patch,
    state.project.thumbnail,
  );
  return state.edit(change.edits, change.also);
}

describe('what the Skin menu writes', () => {
  it('is the chosen skin in every gameplay clip, as one step the history takes back at once', () => {
    const { project, ids } = twoClips('builtin:flat');
    const state = newState(project);
    const before = skinsOf(state.timeline);
    expect(before).toEqual(['builtin:clean', 'builtin:flat']);
    const outcome = choose(state, { skinId: 'imported:neon' });
    expect(outcome.ok).toBe(true);
    expect(skinsOf(state.timeline)).toEqual(['imported:neon', 'imported:neon']);
    expect(skinChoiceOf(state.timeline, BUILTIN_STYLES).skinId).toBe('imported:neon');
    // One step: one undo gives both clips their skins back.
    state.undo();
    expect(skinsOf(state.timeline)).toEqual(before);
    expect(playfieldClipsOf(state.timeline).map((clip) => clip.id)).toEqual(ids);
  });

  it('is labelled as the skin change of several clips', () => {
    const { project } = twoClips('builtin:flat');
    const state = newState(project);
    const outcome = choose(state, { skinId: 'imported:neon' });
    expect(outcome).toMatchObject({ ok: true });
    expect(outcome.ok && outcome.label).toMatch(/^Change skin of \d+ clips$/);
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
    const choice = skinChoiceOf(state.timeline, BUILTIN_STYLES);
    expect(choice.clips).toHaveLength(1);
    const done = choose(state, { skinId: 'imported:neon' });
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
  });
});

describe('what the Skin menu writes beyond the gameplay clips', () => {
  it('writes every clip that has a skin, the mod icons and thumbnail that use a skin, in one step', () => {
    const project = wholeProject();
    const state = newState(project);
    const skinClips = skinClipsOf(state.timeline);
    // Playfield, failure effect, game sound (play and fail), skin elements.
    expect(new Set(skinClips.map((clip) => clip.kind))).toEqual(
      new Set(['playfield', 'fail', 'gameplayAudio', 'element']),
    );
    const iconClips = state.timeline.video
      .flatMap((track) => track.clips)
      .filter(
        (clip) =>
          (clip.kind === 'element' || clip.kind === 'scene') && clip.skinId === 'imported:icons',
      );
    expect(iconClips.length).toBeGreaterThan(1);
    expect(choose(state, { skinId: 'imported:neon' }).ok).toBe(true);
    for (const clip of skinClipsOf(state.timeline)) {
      expect(clipSkinOf(clip, 'horizontal')?.skinId, `${clip.kind} ${clip.id}`).toBe(
        'imported:neon',
      );
    }
    for (const clip of iconClips) {
      const now = state.timeline.video
        .flatMap((track) => track.clips)
        .find((c) => c.id === clip.id);
      expect((now as { skinId?: string }).skinId).toBe('imported:neon');
    }
    expect(state.project.thumbnail.skinId).toBe('imported:neon');
    // One step takes all of it back.
    state.undo();
    expect(JSON.stringify(state.project)).toBe(JSON.stringify(project));
    // That was the only step.
    state.undo();
    expect(JSON.stringify(state.project)).toBe(JSON.stringify(project));
  });

  it('leaves the clips on text badges as they are', () => {
    const project = wholeProject();
    const state = newState(project);
    const textual = state.timeline.video
      .flatMap((track) => track.clips)
      .filter(
        (clip) =>
          clip.kind === 'element' &&
          clip.styleId === 'builtin:leaderboard.arc' &&
          clip.skinId === undefined,
      );
    expect(textual.length).toBeGreaterThan(0);
    choose(state, { skinId: 'imported:neon' });
    for (const clip of textual) {
      const now = state.timeline.video
        .flatMap((track) => track.clips)
        .find((c) => c.id === clip.id);
      expect(now).toEqual(clip);
    }
  });

  it('leaves the thumbnail on text badges as it is', () => {
    const project = wholeProject();
    const plain = { ...project, thumbnail: withThumbnailSkin(project.thumbnail, null) };
    const state = newState(plain);
    choose(state, { skinId: 'imported:neon' });
    expect(state.project.thumbnail).toEqual(plain.thumbnail);
  });

  it('writes Ignore beatmap skin to the clips that have it, and no mod icons', () => {
    const project = wholeProject();
    const state = newState(project);
    expect(choose(state, { ignoreBeatmapSkin: true }).ok).toBe(true);
    for (const clip of skinClipsOf(state.timeline)) {
      const skin = clipSkinOf(clip, 'horizontal')!;
      if (clip.kind === 'gameplayAudio') expect(skin.ignoreBeatmapSkin).toBeNull();
      else expect(skin.ignoreBeatmapSkin, `${clip.kind}`).toBe(true);
    }
    expect(state.project.thumbnail).toEqual(project.thumbnail);
  });

  it('does not write a clip on a locked track', () => {
    const project = wholeProject();
    const locked: EditTimeline = {
      ...project.timeline,
      audio: project.timeline.audio.map((track) =>
        track.clips.some((clip) => clip.kind === 'gameplayAudio')
          ? { ...track, locked: true }
          : track,
      ),
    };
    const state = newState({ ...project, timeline: locked });
    choose(state, { skinId: 'imported:neon' });
    const sounds = state.timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    expect(sounds.length).toBeGreaterThan(0);
    for (const sound of sounds)
      expect(sound).toEqual(locked.audio.flatMap((t) => t.clips).find((c) => c.id === sound.id));
  });
});
