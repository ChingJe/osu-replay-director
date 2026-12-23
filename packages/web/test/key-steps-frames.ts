import { vi } from 'vitest';

/** The page's frames, run by hand, and its visibility: what the clock of the key steps runs on. */
export function stubFrames(options: { reducedMotion?: boolean } = {}) {
  const waiting = new Map<number, (now: number) => void>();
  let ids = 0;
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => {
    waiting.set(++ids, run);
    return ids;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => waiting.delete(id));
  vi.stubGlobal('matchMedia', () => ({ matches: options.reducedMotion === true }));
  return {
    waiting: () => waiting.size,
    frame(now: number): void {
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run(now);
    },
  };
}
