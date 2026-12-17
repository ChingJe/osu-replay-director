/**
 * The look a playback is loaded with: the project's, whether the studio is open or not (the skin of
 * its first playfield clip, what of the beatmap its clips leave out, its intro skip and its hit
 * sound choice); two sets of options differ when the playback would have to be loaded again.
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
import { projectLookOf, sameLook } from '../src/project/load-look.ts';
import type { PlaybackOptions } from '../src/play/playback-types.ts';
import type { SkinInfo } from '@ord/core';
import { clipSkinOf, elementClipsOf, playfieldClipsOf, skinClipsOf } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';
import { editContext, newTimeline } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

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

/** A project with its first playfield clip in another skin and other gameplay choices. */
function other(skipIntro = true): { timeline: EditTimeline; skipIntro: boolean } {
  const timeline = newTimeline();
  const first = playfieldClipsOf(timeline)[0]!;
  return {
    timeline: withLook(timeline, [first.id], {
      skinId: 'imported:project',
      ignoreBeatmapColours: true,
      ignoreBeatmapSkin: true,
      cursorSize: 1.4,
      automaticCursorSize: true,
      hideHit300: false,
    }),
    skipIntro,
  };
}

/** The look of `project` as a playback is loaded with it. */
const lookOf = (project: { timeline: EditTimeline; skipIntro: boolean }) =>
  projectLookOf(project.timeline, project.skipIntro);

describe('the look a playback is loaded with', () => {
  it('is the project’s skin and what its first clip leaves out, whatever the settings are', () => {
    const loaded = withProjectLook(PLAYER, lookOf(other()));
    expect(loaded.target).toEqual({ ...PLAYER.target, skinId: 'imported:project' });
    expect(loaded.playback).toMatchObject({
      ignoreBeatmapColours: true,
      ignoreBeatmapSkin: true,
      audioOffsetMs: 30,
    });
  });

  it('is the project’s cursor size, automatic cursor size and 300s, where it starts drawing', () => {
    const loaded = withProjectLook(PLAYER, lookOf(other()));
    expect(loaded.playback.cursorSize).toBe(1.4);
    expect(loaded.playback.automaticCursorSize).toBe(true);
    expect(loaded.showHit300).toBe(true);
  });

  it('loads with the beatmap’s own samples: each game sound clip hears its own choice (`PlayerSounds`)', () => {
    const timeline = newTimeline();
    const sound = timeline.audio
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'gameplayAudio')!;
    const made = applyEdit(
      timeline,
      { op: 'setHitsounds', clips: [sound.id], ignore: true },
      editContext(),
    );
    if (!made.ok) throw new Error(made.reason);
    const ignoring = withProjectLook(PLAYER, projectLookOf(made.timeline, true));
    expect(ignoring.playback.ignoreBeatmapHitsounds).toBe(false);
    // So changing the clip's switch loads nothing again.
    expect(
      sameLook(
        lookOfOptions(ignoring),
        lookOfOptions(withProjectLook(PLAYER, projectLookOf(timeline, true))),
      ),
    ).toBe(true);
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
    const loaded = withProjectLook(PLAYER, projectLookOf(edited, true));
    expect(loaded.target.skinId).toBe(first!.look.skinId);
  });

  it('is the project’s intro skip', () => {
    const off = withProjectLook(PLAYER, lookOf(other(false)));
    const on = withProjectLook(PLAYER, lookOf(other(true)));
    expect(off.playback.skipIntro).toBe(false);
    expect(on.playback.skipIntro).toBe(true);
  });

  it('differs when the skin or what is loaded differs, not when the audio offset does', () => {
    expect(
      sameLook(lookOfOptions(withProjectLook(PLAYER, lookOf(other()))), lookOfOptions(PLAYER)),
    ).toBe(false);
    const offset = { ...PLAYER, playback: { ...PLAYER.playback, audioOffsetMs: -50 } };
    expect(sameLook(lookOfOptions(offset), lookOfOptions(PLAYER))).toBe(true);
    for (const change of [
      { skipIntro: false },
      { ignoreBeatmapSkin: !PLAYER.playback.ignoreBeatmapSkin },
      { ignoreBeatmapColours: !PLAYER.playback.ignoreBeatmapColours },
    ]) {
      const moved = { ...PLAYER, playback: { ...PLAYER.playback, ...change } };
      expect(sameLook(lookOfOptions(moved), lookOfOptions(PLAYER)), JSON.stringify(change)).toBe(
        false,
      );
    }
  });

  it('does not differ when a clip other than the first changes its look, or the first only what is drawn', () => {
    const timeline = newTimeline();
    const [first] = playfieldClipsOf(timeline);
    const before = lookOfOptions(withProjectLook(PLAYER, projectLookOf(timeline, true)));
    // The cursor and the 300s are drawn by the clip at each moment: nothing is loaded for them.
    const edited = withLook(timeline, [first!.id], { cursorSize: 1.7, hideHit300: false });
    const after = lookOfOptions(withProjectLook(PLAYER, projectLookOf(edited, true)));
    expect(sameLook(before, after)).toBe(true);
  });
});

describe("an Auto play's mods and cursor", () => {
  const project = { auto: PROJECT_AUTO };

  it('are the project’s: its mods set how long the play is, its cursor is what is shown', () => {
    const wanted = withProjectAuto(PLAYER, project).auto;
    expect(wanted).toBe(PROJECT_AUTO);
    expect(lookOfOptions(withProjectAuto(PLAYER, project)).autoMods).toEqual(PROJECT_AUTO.mods);
  });

  it('are the settings’ for a replay, whose file says how it was played', () => {
    const replay = { ...PLAYER, replay: {} as never };
    expect(withProjectAuto(replay, project)).toBe(replay);
    expect(lookOfOptions({ ...replay, auto: PROJECT_AUTO }).autoMods).toEqual([]);
  });

  it('are the settings’ when the project has none to give', () => {
    expect(withProjectAuto(PLAYER, { auto: null })).toBe(PLAYER);
  });

  it('load the playback again when the mods differ, not when only the cursor does', () => {
    const settings = lookOfOptions(PLAYER);
    const wanted = lookOfOptions(withProjectAuto(PLAYER, project));
    expect(sameLook(wanted, settings)).toBe(false);
    const cursorOnly = { auto: { ...PROJECT_AUTO, mods: DEFAULT_PREFS.auto.mods } };
    expect(sameLook(lookOfOptions(withProjectAuto(PLAYER, cursorOnly)), settings)).toBe(true);
    // The speed of the same mod counts.
    const slower = {
      auto: { ...PROJECT_AUTO, mods: [{ acronym: 'DT', settings: { speed_change: 1.5 } }] },
    };
    expect(sameLook(wanted, lookOfOptions(withProjectAuto(PLAYER, slower)))).toBe(false);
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

describe('a project whose failure effect, game sound or skin elements name a skin the library lacks', () => {
  const skins = [
    { id: 'builtin:clean', name: 'Clean (built-in)' },
    { id: 'imported:there', name: 'There' },
  ] as unknown as SkinInfo[];

  it('gives each of them the default skin, and no clip that has a skin the library has', () => {
    const project = wholeProject();
    const named = applyEdit(
      project.timeline,
      {
        op: 'setClipSkin',
        clips: skinClipsOf(project.timeline).map((clip) => clip.id),
        skinId: 'imported:gone',
      },
      editContext(FAILED),
    );
    if (!named.ok) throw new Error(named.reason);
    const repaired = withSkinsRepaired(named.timeline, skins)!;
    expect(repaired.name).toBe('Clean (built-in)');
    const after = skinClipsOf(repaired.timeline);
    expect(after.length).toBe(skinClipsOf(named.timeline).length);
    for (const clip of after) expect(clipSkinOf(clip)?.skinId, clip.kind).toBe('builtin:clean');
    // The mod icons are the mod icon repair's: they keep what they name.
    const board = (timeline: EditTimeline) =>
      elementClipsOf(timeline).find((clip) => clip.skinId === 'imported:icons');
    expect(board(repaired.timeline)).toEqual(board(named.timeline));
    // The time line given is not changed.
    expect(
      skinClipsOf(named.timeline).every((clip) => clipSkinOf(clip)?.skinId === 'imported:gone'),
    ).toBe(true);
  });

  it('touches only the clips whose skin is gone', () => {
    const project = wholeProject();
    const named = applyEdit(
      project.timeline,
      {
        op: 'setClipSkin',
        clips: skinClipsOf(project.timeline).map((clip) => clip.id),
        skinId: 'imported:there',
      },
      editContext(FAILED),
    );
    if (!named.ok) throw new Error(named.reason);
    expect(withSkinsRepaired(named.timeline, skins)).toBeNull();
  });
});
