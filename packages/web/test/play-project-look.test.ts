/**
 * The look a playback is loaded with: the player's settings outside the studio, the project's skin
 * and gameplay look while the studio is open; two sets of options differ when the playback would
 * have to be loaded again.
 */
import { describe, expect, it } from 'vitest';
import { lookOfOptions, skinFallback, withProjectLook } from '../src/play/project-look.ts';
import { sameLook } from '../src/project/load-look.ts';
import type { PlaybackOptions } from '../src/play/playback-types.ts';
import type { SkinInfo } from '@ord/core';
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

  it('keeps the player’s background dim: the project has none (its background is a clip)', () => {
    const dimmed = { ...PLAYER, playback: { ...PLAYER.playback, backgroundDim: 35 } };
    expect(withProjectLook(dimmed, OTHER).playback.backgroundDim).toBe(35);
  });

  it('is the same as the player’s when the project has the player’s look', () => {
    const same = withProjectLook(
      PLAYER,
      skinOfPrefs({ ...DEFAULT_PREFS, skinId: 'builtin:clean' }),
    );
    expect(sameLook(lookOfOptions(same), lookOfOptions(PLAYER))).toBe(true);
  });

  it('differs when the skin or any of the gameplay look differs, not when the audio offset does', () => {
    expect(sameLook(lookOfOptions(withProjectLook(PLAYER, OTHER)), lookOfOptions(PLAYER))).toBe(
      false,
    );
    const skinOnly = withProjectLook(PLAYER, {
      ...skinOfPrefs({ ...DEFAULT_PREFS, skinId: 'builtin:clean' }),
      skinId: 'builtin:flat',
    });
    expect(sameLook(lookOfOptions(skinOnly), lookOfOptions(PLAYER))).toBe(false);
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
});

describe('comparing looks', () => {
  it('compares the values the project keeps as they are, not through the settings’ percent', () => {
    // 0.07 and 0.29 do not survive a trip through percent (x * 100 / 100) unchanged.
    for (const dim of [0.07, 0.29, 0.57, 0.58]) {
      const kept = {
        skinId: 'builtin:clean',
        gameplay: { ...skinOfPrefs(DEFAULT_PREFS).gameplay, cursorSize: dim },
      };
      expect(sameLook(kept, { ...kept, gameplay: { ...kept.gameplay } }), String(dim)).toBe(true);
      expect(
        sameLook(kept, { ...kept, gameplay: { ...kept.gameplay, cursorSize: dim + 0.01 } }),
      ).toBe(false);
    }
  });
});

describe('a project whose skin the library lacks', () => {
  const skins = [
    { id: 'builtin:clean', name: 'Clean (built-in)' },
    { id: 'imported:there', name: 'There' },
  ] as unknown as SkinInfo[];

  it('keeps its skin when the library has it', () => {
    expect(skinFallback(skins, 'imported:there')).toBeNull();
  });

  it('falls back to the default skin, with the name the library gives it', () => {
    expect(skinFallback(skins, 'imported:gone')).toEqual({
      skinId: DEFAULT_PREFS.skinId,
      name: 'Clean (built-in)',
    });
    expect(skinFallback([], 'imported:gone')?.skinId).toBe(DEFAULT_PREFS.skinId);
  });
});
