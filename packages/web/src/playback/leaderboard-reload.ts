/**
 * Debouncing the playback's reload of the boards: a load takes a while (a filtered leaderboard is
 * up to thirty requests), so a burst of edits makes one.
 */

/**
 * Calls `run` once, `delayMs` after the last call of the returned function (a burst of calls, such
 * as a button clicked quickly, makes one); `cancel` drops a call that is waiting.
 */
export function debounced(run: () => void, delayMs: number): { (): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const call = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      run();
    }, delayMs);
  };
  call.cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return call;
}
