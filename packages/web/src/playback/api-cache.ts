/**
 * When the osu! API cache was last cleared in this window ("Clear the API cache" in the
 * settings), which also deletes the players' pictures downloaded: what was made of them before
 * (a playback's pictures) is downloaded again before a job names them (`WidgetFeed.current`).
 */

let generation = 0;

/** The API cache was cleared. */
export function apiCacheCleared(): void {
  generation++;
}

/** How many times the API cache was cleared: a change says the pictures kept went. */
export function apiCacheGeneration(): number {
  return generation;
}
