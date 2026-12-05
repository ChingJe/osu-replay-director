/**
 * Clips whose mod icons are of a skin the library no longer has: they go back to text badges in
 * one step that can be undone, with a warning; the clips of skins that are there are left alone.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { repairMissingModIconSkins } from '../src/project/mod-icon-repair.ts';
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

describe('repairMissingModIconSkins', () => {
  it('turns the clips of a skin the library lacks back to text badges, in one step, and warns', () => {
    const state = stateWith('imported:kept', 'imported:deleted');
    const told: [string, string | undefined][] = [];
    expect(repairMissingModIconSkins(state, SKINS, (m, k) => told.push([m, k]))).toBe(true);
    expect(skinOf(state.timeline, 0)).toBe('imported:kept');
    expect(skinOf(state.timeline, 1)).toBeUndefined();
    expect(told).toHaveLength(1);
    expect(told[0]![1]).toBe('warning');
    expect(told[0]![0]).toContain('deleted');
    // One step: undoing it brings the skin back.
    state.undo();
    expect(skinOf(state.timeline, 1)).toBe('imported:deleted');
  });

  it('does nothing, and says nothing, when every skin is there or no clip chose one', () => {
    const told: string[] = [];
    for (const state of [stateWith('imported:kept', null), stateWith(null, null)]) {
      expect(repairMissingModIconSkins(state, SKINS, (m) => told.push(m))).toBe(false);
    }
    expect(told).toEqual([]);
  });

  it('also reaches a clip whose style draws no icons now (its choice stays no longer)', () => {
    const state = stateWith('imported:deleted', null);
    const [clip] = elementClipsOf(state.timeline).filter((c) => c.skinId === 'imported:deleted');
    state.edit({ op: 'setLook', clips: [clip!.id], styleId: 'builtin:leaderboard.classic' });
    expect(repairMissingModIconSkins(state, SKINS, () => {})).toBe(true);
    expect(elementClipsOf(state.timeline).every((c) => c.skinId === undefined)).toBe(true);
  });
});
