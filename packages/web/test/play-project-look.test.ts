/**
 * The look a playback is loaded with: the player's settings outside the studio, the skin of the
 * project's first playfield clip and its intro skip while the studio is open; two sets of options
 * differ when the playback would have to be loaded again.
 */
import { describe, expect, it } from 'vitest';
import { applyEdit } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook } from '@ord/core/edit';
import {
  lookOfOptions,
  withProjectAuto,
  withProjectLook,
  withSkinsRepaired,
} from '../src/play/project-look.ts';
import { sameLook } from '../src/project/load-look.ts';
import type { PlaybackOptions } from '../src/play/playback-types.ts';
import type { SkinInfo } from '@ord/core';
import { playfieldClipsOf } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';
import { editContext, newTimeline } from './project-fixtures.ts';

/** The options of a player with the default settings (only what the look reads). */
const PLAYER = {
  target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
  showHit300: DEFAULT_PREFS.showHit300,
  playback: { ...DEFAULT_PREFS.playback, audioOffsetMs: 30 },
  replay: null,
  auto: DEFAULT_PREFS.auto,
} as unknown as PlaybackOptions;

/** The Auto play of a project that is not the settings'. */
const PROJECT_AUTO: AutoSettings = {
  ...DEFAULT_PREFS.auto,
  cursor: { ...DEFAULT_PREFS.auto.cursor, style: 'dancer' },
  mods: [{ acronym: 'DT', settings: { speed_change: 1.25 } }],
};

/** `timeline` with the playfield clips `ids` set as `patch` says. */
function withLook(
  timeline: EditTimeline,
  ids: readonly string[],
  patch: Partial<PlayfieldLook>,
): EditTimeline {
  const result = applyEdit(
    timeline,
    { op: 'setPlayfieldLook', clips: [...ids], patch },
    editContext(),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

/** A project with its first playfield clip in another skin, ignoring the beatmap's colours. */
function other(): { timeline: EditTimeline; skipIntro: boolean } {
  const timeline = newTimeline();
  const first = playfieldClipsOf(timeline)[0]!;
  return {
    timeline: withLook(timeline, [first.id], {
      skinId: 'imported:project',
      ignoreBeatmapColours: true,
      cursorSize: 1.4,
    }),
    skipIntro: true,
  };
}

describe('the look a playback is loaded with', () => {
  it('is the skin of the first playfield clip in the studio, and the player’s audio offset', () => {
    const loaded = withProjectLook(PLAYER, other());
    expect(loaded.target).toEqual({ ...PLAYER.target, skinId: 'imported:project' });
    expect(loaded.playback).toMatchObject({ ignoreBeatmapColours: true, audioOffsetMs: 30 });
  });

  it('leaves how the cursor and the 300s are drawn to the clips: they are the player’s', () => {
    const loaded = withProjectLook(PLAYER, other());
    expect(loaded.playback.cursorSize).toBe(PLAYER.playback.cursorSize);
    expect(loaded.showHit300).toBe(PLAYER.showHit300);
  });

  it('keeps the player’s background dim: the project has none (its background is a clip)', () => {
    const dimmed = { ...PLAYER, playback: { ...PLAYER.playback, backgroundDim: 35 } };
    expect(withProjectLook(dimmed, other()).playback.backgroundDim).toBe(35);
  });

  it('follows the first clip by its start, not a later one', () => {
    const base = newTimeline();
    const clips = playfieldClipsOf(base);
    const split = applyEdit(
      base,
      { op: 'split', clips: [clips[0]!.id], at: clips[0]!.start + 3000, alone: true },
      editContext(),
    );
    if (!split.ok) throw new Error(split.reason);
    const [first, second] = playfieldClipsOf(split.timeline);
    const edited = withLook(split.timeline, [second!.id], { skinId: 'imported:later' });
    expect(first!.start).toBeLessThan(second!.start);
    const loaded = withProjectLook(PLAYER, { timeline: edited, skipIntro: true });
    expect(loaded.target.skinId).toBe(first!.look.skinId);
  });

  it('is the project’s intro skip', () => {
    const off = withProjectLook(PLAYER, { ...other(), skipIntro: false });
    const on = withProjectLook(PLAYER, { ...other(), skipIntro: true });
    expect(off.playback.skipIntro).toBe(false);
    expect(on.playback.skipIntro).toBe(true);
  });

  it('differs when the skin or what is loaded differs, not when the audio offset does', () => {
    expect(sameLook(lookOfOptions(withProjectLook(PLAYER, other())), lookOfOptions(PLAYER))).toBe(
      false,
    );
    const offset = { ...PLAYER, playback: { ...PLAYER.playback, audioOffsetMs: -50 } };
    expect(sameLook(lookOfOptions(offset), lookOfOptions(PLAYER))).toBe(true);
    for (const change of [
      { cursorSize: 0.6 },
      { automaticCursorSize: true },
      { skipIntro: false },
      { ignoreBeatmapHitsounds: true },
      { ignoreBeatmapSkin: true },
    ]) {
      const moved = { ...PLAYER, playback: { ...PLAYER.playback, ...change } };
      expect(sameLook(lookOfOptions(moved), lookOfOptions(PLAYER)), JSON.stringify(change)).toBe(
        false,
      );
    }
    expect(
      sameLook(lookOfOptions({ ...PLAYER, showHit300: !PLAYER.showHit300 }), lookOfOptions(PLAYER)),
    ).toBe(false);
  });

  it('does not differ when a clip other than the first changes its look, or the first its cursor', () => {
    const timeline = newTimeline();
    const [first] = playfieldClipsOf(timeline);
    const before = lookOfOptions(withProjectLook(PLAYER, { timeline, skipIntro: true }));
    const edited = withLook(timeline, [first!.id], { cursorSize: 1.7, hideHit300: false });
    const after = lookOfOptions(withProjectLook(PLAYER, { timeline: edited, skipIntro: true }));
    expect(sameLook(before, after)).toBe(true);
  });
});

describe("an Auto play's mods and cursor", () => {
  const project = { auto: PROJECT_AUTO };

  it('are the project’s mods always, and its cursor in the studio only', () => {
    const outside = withProjectAuto(PLAYER, project, false).auto;
    expect(outside.mods).toEqual(PROJECT_AUTO.mods);
    expect(outside.cursor).toBe(DEFAULT_PREFS.auto.cursor);
    expect(outside.naturalPreset).toBe(DEFAULT_PREFS.auto.naturalPreset);
    expect(withProjectAuto(PLAYER, project, true).auto).toBe(PROJECT_AUTO);
  });

  it('are the settings’ for a replay, whose file says how it was played', () => {
    const replay = { ...PLAYER, replay: {} as never };
    expect(withProjectAuto(replay, project, true)).toBe(replay);
    expect(withProjectAuto(replay, project, false)).toBe(replay);
    expect(lookOfOptions({ ...replay, auto: PROJECT_AUTO }).autoMods).toEqual([]);
  });

  it('are the settings’ when the project has none to give', () => {
    expect(withProjectAuto(PLAYER, { auto: null }, true)).toBe(PLAYER);
  });

  it('load the playback again when the mods differ, not when only the cursor does', () => {
    const settings = lookOfOptions(PLAYER);
    // Outside the studio the mods are the project's already: no second load when it opens.
    const outside = lookOfOptions(withProjectAuto(PLAYER, project, false));
    expect(sameLook(outside, lookOfOptions(withProjectAuto(PLAYER, project, true)))).toBe(true);
    expect(sameLook(outside, settings)).toBe(false);
    const cursorOnly = { auto: { ...PROJECT_AUTO, mods: DEFAULT_PREFS.auto.mods } };
    expect(sameLook(lookOfOptions(withProjectAuto(PLAYER, cursorOnly, true)), settings)).toBe(true);
    // The speed of the same mod counts.
    const slower = {
      auto: { ...PROJECT_AUTO, mods: [{ acronym: 'DT', settings: { speed_change: 1.5 } }] },
    };
    expect(sameLook(outside, lookOfOptions(withProjectAuto(PLAYER, slower, false)))).toBe(false);
  });
});

describe('comparing looks', () => {
  it('compares the values as they are, not through the settings’ percent', () => {
    // 0.07 and 0.29 do not survive a trip through percent (x * 100 / 100) unchanged.
    const base = lookOfOptions(PLAYER);
    for (const size of [0.07, 0.29, 0.57, 0.58]) {
      const kept = { ...base, cursorSize: size };
      expect(sameLook(kept, { ...kept }), String(size)).toBe(true);
      expect(sameLook(kept, { ...kept, cursorSize: size + 0.01 })).toBe(false);
    }
  });
});

describe('a project with a playfield whose skin the library lacks', () => {
  const skins = [
    { id: 'builtin:clean', name: 'Clean (built-in)' },
    { id: 'imported:there', name: 'There' },
  ] as unknown as SkinInfo[];

  it('keeps every skin when the library has them all', () => {
    const timeline = withLook(
      newTimeline(),
      playfieldClipsOf(newTimeline()).map((c) => c.id),
      {
        skinId: 'imported:there',
      },
    );
    expect(withSkinsRepaired(timeline, skins)).toBeNull();
  });

  it('gives the default skin to the clips whose skin is gone and no other, with the library’s name for it', () => {
    const base = newTimeline();
    const split = applyEdit(
      base,
      {
        op: 'split',
        clips: ['playfield-1'],
        at: playfieldClipsOf(base)[0]!.start + 3000,
        alone: true,
      },
      editContext(),
    );
    if (!split.ok) throw new Error(split.reason);
    const [a, b] = playfieldClipsOf(split.timeline);
    let timeline = withLook(split.timeline, [a!.id], { skinId: 'imported:there' });
    timeline = withLook(timeline, [b!.id], { skinId: 'imported:gone' });
    const repaired = withSkinsRepaired(timeline, skins)!;
    expect(repaired.name).toBe('Clean (built-in)');
    const [ra, rb] = playfieldClipsOf(repaired.timeline);
    expect(ra!.look.skinId).toBe('imported:there');
    expect(rb!.look.skinId).toBe(DEFAULT_PREFS.skinId);
    // The time line given is not changed.
    expect(playfieldClipsOf(timeline)[1]!.look.skinId).toBe('imported:gone');
  });
});
