/**
 * JSON for the job the preview gives its page: the states of the checks hold numbers JSON cannot
 * write (the first place of a leaderboard that follows the play is at minus infinity), so those
 * are written as `{"$number":"-Infinity"}` and read back as the numbers they were.
 */

const NON_FINITE = '$number';

/** `value` as JSON text that {@link fromPreviewJson} reads back to the same data. */
export function toPreviewJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    typeof entry === 'number' && !Number.isFinite(entry) ? { [NON_FINITE]: String(entry) } : entry,
  );
}

/** The data {@link toPreviewJson} wrote. */
export function fromPreviewJson(text: string): unknown {
  return JSON.parse(text, (_key, entry: unknown) => {
    if (typeof entry === 'object' && entry !== null && NON_FINITE in entry) {
      return Number((entry as Record<string, string>)[NON_FINITE]);
    }
    return entry;
  });
}
