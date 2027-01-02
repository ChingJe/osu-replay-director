/**
 * The "Skin & gameplay" section of playfield clips as data, and what its edits do to the history:
 * each is one named step on the clips named and on no other.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, playfieldClipsOf } from '@ord/core/edit';
import type { PlayfieldClip } from '@ord/core/edit';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import {
  SWITCH_ROWS,
  allHaveLook,
  sharedValue,
  switchPatch,
  switchShown,
} from '../src/project/skin-gameplay.ts';
import { FACTS, SKIN_LOOK, newState, newTimeline, editContext } from './project-fixtures.ts';
import { applyEdit } from '@ord/core/edit';

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: splitPlay(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

/** A time line whose play is cut into two playfield clips. */
function splitPlay() {
  const base = newTimeline();
  const first = playfieldClipsOf(base)[0]!;
  const result = applyEdit(
    base,
    { op: 'split', clips: [first.id], at: first.start + 3000, alone: true },
    editContext(),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

const row = (key: (typeof SWITCH_ROWS)[number]['key']) => SWITCH_ROWS.find((r) => r.key === key)!;

describe('the rows of the section', () => {
  it('list the switches the project panel had, without Skip intro and the hit sounds (not a playfield’s)', () => {
    expect(SWITCH_ROWS.map((entry) => entry.label)).toEqual([
      'Follow circle size',
      'Show 300s',
      'Ignore beatmap skin',
      'Ignore beatmap colours',
    ]);
  });

  it('show 300s is the opposite of the stored hideHit300', () => {
    const [clip] = playfieldClipsOf(newTimeline()) as [PlayfieldClip];
    const hidden = { ...clip, look: { ...clip.look, hideHit300: true } };
    expect(switchShown([hidden], row('hideHit300'))).toBe(false);
    expect(switchPatch(row('hideHit300'), true)).toEqual({ hideHit300: false });
    expect(switchPatch(row('ignoreBeatmapSkin'), true)).toEqual({ ignoreBeatmapSkin: true });
  });

  it('say Mixed (null) for clips that differ and the value for clips that agree', () => {
    const [a, b] = playfieldClipsOf(splitPlay()) as [PlayfieldClip, PlayfieldClip];
    expect(switchShown([a, b], row('automaticCursorSize'))).toBe(false);
    const differing = { ...b, look: { ...b.look, automaticCursorSize: true } };
    expect(switchShown([a, differing], row('automaticCursorSize'))).toBeNull();
    expect(sharedValue([])).toBeNull();
    expect(sharedValue([1, 1, 1])).toBe(1);
    expect(sharedValue([1, 2])).toBeNull();
  });
});

describe('the edits of the section', () => {
  it('are one named step of the history each, on the clip named only, and undo puts the value back', () => {
    const state = newState(project());
    const [a, b] = playfieldClipsOf(state.committed.timeline) as [PlayfieldClip, PlayfieldClip];
    const before = JSON.stringify(b.look);
    state.edit({ op: 'setPlayfieldLook', clips: [a.id], patch: { skinId: 'imported:other' } });
    state.edit({ op: 'setPlayfieldLook', clips: [a.id], patch: { cursorSize: 1.5 } });
    for (const entry of SWITCH_ROWS) {
      const now = switchShown([playfieldClipsOf(state.committed.timeline)[0]!], entry)!;
      state.edit({ op: 'setPlayfieldLook', clips: [a.id], patch: switchPatch(entry, !now) });
    }
    const [after, untouched] = playfieldClipsOf(state.committed.timeline) as [
      PlayfieldClip,
      PlayfieldClip,
    ];
    expect(after.look).toEqual({
      skinId: 'imported:other',
      cursorSize: 1.5,
      automaticCursorSize: true,
      hideHit300: false,
      ignoreBeatmapSkin: false,
      ignoreBeatmapColours: false,
    });
    expect(JSON.stringify(untouched.look)).toBe(before);
    const labels: string[] = [];
    for (let label = state.undo(); label !== null; label = state.undo()) labels.push(label);
    expect(labels.map((label) => label.replace(/ of .*$/, ''))).toEqual([
      'Ignore beatmap colours',
      'Ignore beatmap skin',
      'Show 300s',
      'Follow circle size',
      'Cursor size',
      'Change skin',
    ]);
    expect(JSON.stringify(playfieldClipsOf(state.committed.timeline)[0]!.look)).toBe(before);
  });

  it('write one value to every clip selected, as one step', () => {
    const state = newState(project());
    const ids = playfieldClipsOf(state.committed.timeline).map((clip) => clip.id);
    state.edit({ op: 'setPlayfieldLook', clips: ids, patch: { skinId: 'imported:both' } });
    expect(playfieldClipsOf(state.committed.timeline).map((clip) => clip.look.skinId)).toEqual([
      'imported:both',
      'imported:both',
    ]);
    expect(state.undoLabel).toBe('Change skin of 2 clips');
    state.undo();
    expect(state.undoLabel).toBeNull();
  });

  it('refuse a clip that is no playfield and a value no look can have', () => {
    const state = newState(project());
    const [a] = playfieldClipsOf(state.committed.timeline);
    expect(
      state.edit({ op: 'setPlayfieldLook', clips: ['player-card'], patch: { skinId: 'x:y' } }).ok,
    ).toBe(false);
    expect(
      state.edit({ op: 'setPlayfieldLook', clips: [a!.id], patch: { cursorSize: 9 } }).ok,
    ).toBe(false);
    expect(state.undoLabel).toBeNull();
  });
});

describe('a new project’s Background clip', () => {
  const dimOf = (gameplayDim: number): number => {
    const opened = openProject(builtinSceneLooks(), null);
    const { project: made } = projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS, gameplayDim);
    const clips = made.timeline.video.flatMap((track) => track.clips);
    const background = clips.find((clip) => clip.id === 'background-gameplay');
    return background?.kind === 'background' ? background.dim : -1;
  };

  it('starts with the Dim the settings have (their percent over 100)', () => {
    expect(dimOf(0.4)).toBeCloseTo(0.4);
    expect(dimOf(DEFAULT_PREFS.playback.backgroundDim / 100)).toBeCloseTo(0.9);
  });
});

describe('the reset of the section', () => {
  it('has nothing to do when every clip has the look the settings give, and something when one differs', () => {
    const clips = playfieldClipsOf(splitPlay());
    const seedLook = { ...clips[0]!.look };
    expect(allHaveLook(clips, seedLook)).toBe(true);
    expect(allHaveLook(clips, { ...seedLook, cursorSize: 1.5 })).toBe(false);
    const changed = clips.map((clip, index) =>
      index === 1 ? { ...clip, look: { ...clip.look, hideHit300: false } } : clip,
    );
    expect(allHaveLook(changed, seedLook)).toBe(false);
  });

  it('writes the look to the clips named in one step and to no other clip', () => {
    const state = newState(project());
    const [first, second] = playfieldClipsOf(state.committed.timeline);
    state.edit({
      op: 'setPlayfieldLook',
      clips: [first!.id, second!.id],
      patch: { cursorSize: 1.5, skinId: 'imported:other' },
    });
    state.edit({
      op: 'setPlayfieldLook',
      clips: [first!.id],
      patch: { ...playfieldSeed(DEFAULT_PREFS).look },
    });
    const [reset, kept] = playfieldClipsOf(state.project.timeline);
    expect(reset!.look).toEqual(playfieldSeed(DEFAULT_PREFS).look);
    expect(kept!.look).toMatchObject({ cursorSize: 1.5, skinId: 'imported:other' });
    expect(state.undoLabel).toMatch(/^Skin & gameplay of/);
  });
});
