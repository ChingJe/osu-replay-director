/**
 * What is drawn by script in the interface's own colours (the waveforms, the density of the
 * player's timeline) is drawn again when those colours change: the theme, the mode, or the
 * system's light or dark setting under the System mode. The CSS follows by itself; these
 * pictures are made once, so whoever draws one subscribes here.
 */

const listeners = new Set<() => void>();

/** Calls `listener` after each change of the colours; until `signal` aborts, when one is given. */
export function onLookChange(listener: () => void, signal?: AbortSignal): void {
  if (signal?.aborted) return;
  listeners.add(listener);
  signal?.addEventListener('abort', () => listeners.delete(listener), { once: true });
}

/** Tells the subscribers that the colours changed (the root's attributes are already set). */
export function notifyLookChange(): void {
  for (const listener of [...listeners]) listener();
}
