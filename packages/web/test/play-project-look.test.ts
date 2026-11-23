/**
 * The look a playback is loaded with: the player's settings outside the studio, the project's skin
 * and gameplay look while the studio is open; two sets of options differ when the playback would
 * have to be loaded again.
 */
import { describe, expect, it } from 'vitest';
import { sameLook, withProjectLook } from '../src/play/project-look.ts';
import type { PlaybackOptions } from '../src/play/playback-types.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { skinOfPrefs } from '../src/project/project.ts';

/** The options of a player with the default settings (only what the look reads). */
const PLAYER = {
  target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
  showHit300: DEFAULT_PREFS.showHit300,
  playback: { ...DEFAULT_PREFS.playback, audioOffsetMs: 30 },
} as unknown as PlaybackOptions;

const OTHER = skinOfPrefs({
  ...DEFAULT_PREFS,
  skinId: 'imported:project',
  showHit300: true,
  playback: { ...DEFAULT_PREFS.playback, cursorSize: 1.4, ignoreBeatmapColours: true },
});

describe('the look a playback is loaded with', () => {
  it('is the project’s skin and gameplay look in the studio, and the player’s audio offset', () => {
    const loaded = withProjectLook(PLAYER, OTHER);
    expect(loaded.target).toEqual({ ...PLAYER.target, skinId: 'imported:project' });
    expect(loaded.showHit300).toBe(true);
    expect(loaded.playback).toMatchObject({
      cursorSize: 1.4,
      ignoreBeatmapColours: true,
      audioOffsetMs: 30,
    });
  });

  it('is the same as the player’s when the project has the player’s look', () => {
    const same = withProjectLook(
      PLAYER,
      skinOfPrefs({ ...DEFAULT_PREFS, skinId: 'builtin:clean' }),
    );
    expect(sameLook(same, PLAYER)).toBe(true);
  });

  it('differs when the skin or any of the gameplay look differs, not when the audio offset does', () => {
    expect(sameLook(withProjectLook(PLAYER, OTHER), PLAYER)).toBe(false);
    const skinOnly = withProjectLook(PLAYER, {
      ...skinOfPrefs({ ...DEFAULT_PREFS, skinId: 'builtin:clean' }),
      skinId: 'builtin:flat',
    });
    expect(sameLook(skinOnly, PLAYER)).toBe(false);
    const offset = { ...PLAYER, playback: { ...PLAYER.playback, audioOffsetMs: -50 } };
    expect(sameLook(offset, PLAYER)).toBe(true);
    for (const change of [
      { cursorSize: 0.6 },
      { automaticCursorSize: true },
      { skipIntro: false },
      { ignoreBeatmapHitsounds: true },
      { ignoreBeatmapSkin: true },
    ]) {
      const moved = { ...PLAYER, playback: { ...PLAYER.playback, ...change } };
      expect(sameLook(moved, PLAYER), JSON.stringify(change)).toBe(false);
    }
    expect(sameLook({ ...PLAYER, showHit300: !PLAYER.showHit300 }, PLAYER)).toBe(false);
  });
});
