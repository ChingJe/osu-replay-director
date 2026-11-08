/**
 * What the library screen does as the selection moves (part of the prefs, see `prefs.ts`): whether
 * the selected beatmap's song plays as a preview, and whether the online leaderboard is loaded
 * without being asked for. Both belong to this computer: the first to its speakers, the second
 * to the osu! API connection that is kept on it.
 */

export interface SongSelectPrefs {
  /** Whether the selected beatmap's song plays as a preview; on by default, as in osu!. */
  readonly musicPreview: boolean;
  /**
   * Whether the online leaderboard is loaded once the selection rests on a difficulty with the
   * tab shown, instead of when "Load leaderboard" is pressed. Off by default: every difficulty
   * looked at costs one or two of the API's requests.
   */
  readonly autoLoadLeaderboard: boolean;
}

export const DEFAULT_SONG_SELECT_PREFS: SongSelectPrefs = Object.freeze({
  musicPreview: true,
  autoLoadLeaderboard: false,
});

/** The stored form: each field that is missing or not a boolean takes its default. */
export function parseSongSelectPrefs(value: unknown): SongSelectPrefs {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const flag = (key: keyof SongSelectPrefs): boolean =>
    typeof source[key] === 'boolean' ? source[key] : DEFAULT_SONG_SELECT_PREFS[key];
  return { musicPreview: flag('musicPreview'), autoLoadLeaderboard: flag('autoLoadLeaderboard') };
}
