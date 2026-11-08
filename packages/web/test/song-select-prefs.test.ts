import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { DEFAULT_SONG_SELECT_PREFS, parseSongSelectPrefs } from '../src/prefs/song-select-prefs.ts';

describe('what the library does as the selection moves', () => {
  it('previews the song and waits for the leaderboard to be asked for, by default', () => {
    expect(DEFAULT_PREFS.songSelect).toEqual({ musicPreview: true, autoLoadLeaderboard: false });
  });

  it('is read back field by field, a missing or malformed field taking its default', () => {
    expect(parseSongSelectPrefs({ musicPreview: false, autoLoadLeaderboard: true })).toEqual({
      musicPreview: false,
      autoLoadLeaderboard: true,
    });
    expect(parseSongSelectPrefs({ musicPreview: false })).toEqual({
      musicPreview: false,
      autoLoadLeaderboard: false,
    });
    for (const bad of [
      undefined,
      null,
      'on',
      3,
      [],
      { musicPreview: 'no', autoLoadLeaderboard: 1 },
    ]) {
      expect(parseSongSelectPrefs(bad)).toEqual(DEFAULT_SONG_SELECT_PREFS);
    }
  });

  it('is part of the prefs, and prefs saved before it existed start with the defaults', () => {
    expect(parsePrefs({ songSelect: { musicPreview: false } }).songSelect.musicPreview).toBe(false);
    expect(parsePrefs({ volume: { master: 10 } }).songSelect).toEqual(DEFAULT_SONG_SELECT_PREFS);
  });
});
