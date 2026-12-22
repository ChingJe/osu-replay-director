/** Finding out whether everything the page holds is written, and what is said while it is not. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { retrySaves, settleSaves } from '../src/project/save-guard.ts';
import { holdSaves, onSaveProblem, saveProblem } from '../src/save-problems.ts';
import { loadPrefs, savePrefs } from '../src/prefs/prefs-store.ts';
import { flushProjects, saveProject } from '../src/project/project-files.ts';

const META = {
  name: 'T',
  plays: [{ kind: 'auto' as const, md5: '1'.repeat(32) }],
  title: 'T',
  subtitle: 'S',
  beatmapMd5: null,
  durationMs: 0,
  mediaCount: 0,
  createdAt: 0,
};
const ID = '111111111111';

function page(state: { fail: boolean }): void {
  (globalThis as unknown as { window: unknown }).window = {
    ord: {
      invoke: async () =>
        state.fail
          ? { ok: false, error: { code: 'NO_SPACE', message: 'full' } }
          : { ok: true, value: null },
    },
    addEventListener: () => {},
  };
}

afterEach(async () => {
  page({ fail: false });
  await flushProjects();
  delete (globalThis as unknown as { window?: unknown }).window;
  vi.restoreAllMocks();
});

describe('saves settled', () => {
  it('say whether everything is written, and a failing write shows until it is written', async () => {
    const state = { fail: true };
    page(state);
    const seen: Array<string | null> = [];
    const stop = onSaveProblem(() => seen.push(saveProblem()?.short ?? null));
    saveProject(ID, META, { a: 1 }, true);
    expect(await settleSaves()).toBe(false);
    expect(saveProblem()?.short).toBe('Not saved — the drive is full.');
    // Settings and projects both fail: the mark shows one reason; retrying still fails.
    savePrefs({ ...loadPrefs(), showHit300: true });
    expect(await retrySaves()).toBe(false);
    state.fail = false;
    expect(await retrySaves()).toBe(true);
    expect(saveProblem()).toBeNull();
    stop();
    expect(seen.at(-1)).toBeNull();
    expect(seen.some((entry) => entry !== null)).toBe(true);
  });

  it('are settled only when what changed during the last write is written too', async () => {
    page({ fail: false });
    const written: unknown[] = [];
    const save = async (_: string, { project }: { project: { a: number } }) => {
      written.push(project.a);
      if (project.a < 3) saveProject(ID, META, { a: project.a + 1 }, false);
      return { ok: true, value: null };
    };
    Object.assign(window.ord!, { invoke: save });
    saveProject(ID, META, { a: 1 }, true);
    expect(await settleSaves()).toBe(true);
    expect(written).toEqual([1, 2, 3]);
  });

  it('are not waited for while nothing may be written', async () => {
    page({ fail: false });
    saveProject(ID, META, { a: 1 }, true);
    const release = holdSaves();
    expect(await settleSaves()).toBe(true);
    release();
  });

  it('are settled at once when there is nothing to write', async () => {
    page({ fail: false });
    expect(await settleSaves()).toBe(true);
  });
});
