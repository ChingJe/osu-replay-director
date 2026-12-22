/**
 * Clips whose mod icons are of a skin the library no longer has: they go back to text badges in
 * one step that can be undone, with a warning; the clips of skins that are there are left alone.
 */
import { describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks, clipDrawsSkin, withThumbnailSkin } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import {
  repairMissingModIconSkins,
  repairModIconSkinsAtOpen,
} from '../src/project/mod-icon-repair.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { loadProject, newState, projectMemory, withElement } from './project-fixtures.ts';
import type { StudioState } from '../src/project/studio-state.ts';

const SKINS: SkinInfo[] = [{ id: 'imported:kept', name: 'Kept', author: '', builtin: false }];

/** A project with two Arc leaderboards, each with the skin named. */
function stateWith(first: string | null, second: string | null): StudioState {
  const base = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const added = withElement(withElement(base.timeline, 'leaderboard').timeline, 'leaderboard');
  const state = newState({ ...base, timeline: added.timeline, auto: DEFAULT_PREFS.auto });
  const boards = elementClipsOf(state.timeline).filter((clip) => clip.type === 'leaderboard');
  const clips = boards.slice(-2).map((clip) => clip.id);
  state.edit({ op: 'setLook', clips, styleId: 'builtin:leaderboard.arc' });
  [first, second].forEach((skinId, i) => {
    if (skinId !== null) state.edit({ op: 'setModIcons', clips: [clips[i]!], skinId });
  });
  return state;
}

const skinOf = (timeline: EditTimeline, index: number) =>
  elementClipsOf(timeline).filter((clip) => clip.styleId === 'builtin:leaderboard.arc')[index]!
    .skinId;

/** The skins the clips draw mod icons with; the skin elements' own skin is not one of them. */
const modIconSkins = (timeline: EditTimeline): string[] =>
  elementClipsOf(timeline).flatMap((clip) =>
    clip.skinId !== undefined && !clipDrawsSkin(BUILTIN_STYLES, clip) ? [clip.skinId] : [],
  );

describe('repairMissingModIconSkins', () => {
  it('turns the clips of a skin the library lacks back to text badges, in one step, and warns', () => {
    const state = stateWith('imported:kept', 'imported:deleted');
    const told: [string, string | undefined][] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m, k) => told.push([m, k]))).toBe(true);
    expect(skinOf(state.timeline, 0)).toBe('imported:kept');
    expect(skinOf(state.timeline, 1)).toBeUndefined();
    expect(told).toHaveLength(1);
    expect(told[0]![1]).toBe('warning');
    // The skin is gone, so its id (opaque for an imported skin) is not shown.
    expect(told[0]![0]).toBe(
      'The skin of the mod icons of a clip is not in the library: text badges are used',
    );
    // One step: undoing it brings the skin back.
    state.undo();
    expect(skinOf(state.timeline, 1)).toBe('imported:deleted');
  });

  it('says nothing of a repair the project refuses', () => {
    const state = stateWith('imported:kept', 'imported:deleted');
    vi.spyOn(state, 'commit').mockReturnValue({ ok: false, reason: 'No room' });
    const told: string[] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(false);
    expect(told).toEqual([]);
  });

  it('does nothing, and says nothing, when every skin is there or no clip chose one', () => {
    const told: string[] = [];
    for (const state of [stateWith('imported:kept', null), stateWith(null, null)]) {
      expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(false);
    }
    expect(told).toEqual([]);
  });

  it('leaves the skin of the clips that draw the skin’s images to the skin repair', () => {
    const state = stateWith(null, null);
    const skinElements = elementClipsOf(state.timeline).filter((clip) =>
      clipDrawsSkin(BUILTIN_STYLES, clip),
    );
    expect(skinElements.length).toBeGreaterThan(0);
    // Their skin is not one of SKINS, but it is the clip's own skin, not mod icons.
    expect(skinElements.every((clip) => clip.skinId === 'builtin:clean')).toBe(true);
    const told: string[] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(false);
    expect(told).toEqual([]);
  });

  it('also reaches a clip whose style draws no icons now (its choice stays no longer)', () => {
    const state = stateWith('imported:deleted', null);
    const [clip] = elementClipsOf(state.timeline).filter((c) => c.skinId === 'imported:deleted');
    state.edit({ op: 'setLook', clips: [clip!.id], styleId: 'builtin:leaderboard.classic' });
    expect(repairMissingModIconSkins(state, SKINS, () => {})).toBe(true);
    expect(modIconSkins(state.timeline)).toEqual([]);
  });

  it('puts right a clip on a locked track too, and says how many clips', () => {
    const state = stateWith('imported:deleted', 'imported:deleted');
    const locked = state.timeline.video.map((track) =>
      track.clips.some((clip) => clip.kind === 'element' && clip.skinId !== undefined)
        ? { ...track, locked: true }
        : track,
    );
    state.commit({ timeline: { ...state.timeline, video: locked } }, 'Lock');
    expect(state.timeline.video.some((track) => track.locked === true)).toBe(true);
    const told: string[] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(true);
    expect(modIconSkins(state.timeline)).toEqual([]);
    expect(told).toEqual([
      'The skin of the mod icons of 2 clips is not in the library: text badges are used',
    ]);
  });
});

/** The scene clips of `timeline`. */
const sceneClipsOf = (timeline: EditTimeline): SceneClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is SceneClip => clip.kind === 'scene'),
  );

describe('the repair of the cards and the thumbnail', () => {
  /** A project whose results cards and thumbnail have the skins named. */
  function cardsWith(cards: string, thumbnail: string | null): StudioState {
    const base = loadProject('replay:1', builtinSceneLooks(), projectMemory());
    const state = newState({
      ...base,
      auto: DEFAULT_PREFS.auto,
      thumbnail: thumbnail === null ? base.thumbnail : withThumbnailSkin(base.thumbnail, thumbnail),
    });
    const ids = sceneClipsOf(state.timeline)
      .filter((clip) => clip.scene === 'results')
      .map((clip) => clip.id);
    state.edit({ op: 'setModIcons', clips: ids, skinId: cards });
    return state;
  }

  it('puts a card of a missing skin back to text badges, with the clips', () => {
    const state = cardsWith('imported:deleted', null);
    const told: string[] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(true);
    expect(sceneClipsOf(state.timeline).every((clip) => clip.skinId === undefined)).toBe(true);
    expect(told).toHaveLength(1);
  });

  it('puts the thumbnail of a missing skin back to text badges, in the same one step', () => {
    const state = cardsWith('imported:kept', 'imported:deleted');
    const told: string[] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(true);
    expect(state.project.thumbnail.skinId).toBeUndefined();
    expect(told).toEqual([
      'The skin of the mod icons of the thumbnail is not in the library: text badges are used',
    ]);
    state.undo();
    expect(state.project.thumbnail.skinId).toBe('imported:deleted');
  });

  it('also takes the skin off the look new cards start with, in the same one step', () => {
    const state = cardsWith('imported:kept', null);
    const scenes = structuredClone(state.project.scenes);
    scenes.results[0] = { ...scenes.results[0]!, skinId: 'imported:deleted' };
    scenes.playerCard[0] = { ...scenes.playerCard[0]!, skinId: 'imported:kept' };
    state.commit({ scenes }, 'Look of new cards');
    const told: string[] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(true);
    expect(Object.hasOwn(state.project.scenes.results[0]!, 'skinId')).toBe(false);
    expect(state.project.scenes.playerCard[0]!.skinId).toBe('imported:kept');
    // The cards on the time line keep their own skin, which is there.
    const results = sceneClipsOf(state.timeline).filter((clip) => clip.scene === 'results');
    expect(results.every((clip) => clip.skinId === 'imported:kept')).toBe(true);
    expect(told).toEqual([
      'The skin of the mod icons of the cards added later is not in the library: text badges are used',
    ]);
    state.undo();
    expect(state.project.scenes.results[0]!.skinId).toBe('imported:deleted');
  });

  it('leaves a thumbnail of a skin that is there, and says nothing', () => {
    const state = cardsWith('imported:kept', 'imported:kept');
    expect(repairMissingModIconSkins(state, SKINS, () => {})).toBe(false);
    expect(state.project.thumbnail.skinId).toBe('imported:kept');
  });
});

describe('the repair when a studio opens', () => {
  it('lists the library’s skins and repairs against them', async () => {
    const state = stateWith('imported:kept', 'imported:deleted');
    const told: string[] = [];
    await repairModIconSkinsAtOpen(
      state,
      async () => SKINS,
      (m) => told.push(m),
    );
    expect(skinOf(state.timeline, 1)).toBeUndefined();
    expect(told).toHaveLength(1);
  });

  it('changes and says nothing when the skins cannot be listed', async () => {
    const state = stateWith('imported:kept', 'imported:deleted');
    const told: string[] = [];
    const changed = await repairModIconSkinsAtOpen(
      state,
      async () => {
        throw new Error('library unavailable');
      },
      (m) => told.push(m),
    );
    expect(changed).toBe(false);
    expect(skinOf(state.timeline, 1)).toBe('imported:deleted');
    expect(told).toEqual([]);
  });
});
