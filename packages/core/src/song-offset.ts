// The milliseconds the osu! website sets for a beatmap whose objects are not in time with its
// song ("online offset"): with a positive value the song is heard that much earlier.
// https://osu.ppy.sh/wiki/en/Offset/Online_offset

/** The website's own values are tens of milliseconds; more than this is a damaged value. */
const MAX_SONG_OFFSET_MS = 1000;

/** `value` from outside as an offset in milliseconds; 0 when it is not a usable one. */
export function songOffsetOf(value: unknown): number {
  return Number.isInteger(value) && Math.abs(value as number) <= MAX_SONG_OFFSET_MS
    ? (value as number)
    : 0;
}
