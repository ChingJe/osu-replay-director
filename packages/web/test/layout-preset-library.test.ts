/** The page's copy of the layout preset library: its reads, and who it tells. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoredLayoutPreset } from '@ord/core';
import { LayoutPresetLibrary } from '../src/layout-presets-ui/layout-preset-library.ts';

function stored(id: string): StoredLayoutPreset {
  return {
    id,
    modifiedAt: 0,
    layoutPreset: { manifest: { name: id } },
  } as unknown as StoredLayoutPreset;
}

/** Makes `window.ord` answer `layoutPresets.list` with what `read` gives; `reads` counts the calls. */
function bridge(read: () => Promise<StoredLayoutPreset[]>) {
  const bridged = { reads: 0 };
  const ord = {
    invoke: async (channel: string) => {
      if (channel !== 'layoutPresets.list') throw new Error(channel);
      bridged.reads++;
      return { ok: true, value: await read() };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord };
  return bridged;
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
  vi.restoreAllMocks();
});

describe('reading the library again', () => {
  it('is a new read even when one that began before is under way', async () => {
    // The first read began before a layout preset was saved and answers with the list as it was.
    let list = [stored('a')];
    const releases: (() => void)[] = [];
    const bridged = bridge(() => {
      const answer = [...list];
      return new Promise<StoredLayoutPreset[]>((resolve) => releases.push(() => resolve(answer)));
    });
    const library = new LayoutPresetLibrary();
    const first = library.refresh();
    list = [stored('a'), stored('b')];
    const second = library.refresh();
    const third = library.refresh();
    releases[0]!();
    await first;
    expect(library.layoutPresets.map((entry) => entry.id)).toEqual(['a']);
    // The caller that came meanwhile waits for the read that began after it asked.
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]!();
    await Promise.all([second, third]);
    expect(library.layoutPresets.map((entry) => entry.id)).toEqual(['a', 'b']);
    // One more read for all of them, not one each.
    expect(bridged.reads).toBe(2);
  });

  it('survives a listener that throws, and tells the others', async () => {
    bridge(() => Promise.resolve([stored('a')]));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const library = new LayoutPresetLibrary();
    const heard = vi.fn();
    library.subscribe(() => {
      throw new Error('broken listener');
    });
    library.subscribe(heard);
    await expect(library.refresh()).resolves.toBeUndefined();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(library.loaded).toBe(true);
  });

  it('stops telling a listener that unsubscribed', async () => {
    bridge(() => Promise.resolve([]));
    const library = new LayoutPresetLibrary();
    const heard = vi.fn();
    const stop = library.subscribe(heard);
    await library.refresh();
    stop();
    await library.refresh();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('is not loaded until the list was read once', async () => {
    bridge(() => Promise.resolve([]));
    const library = new LayoutPresetLibrary();
    expect(library.loaded).toBe(false);
    await library.refresh();
    expect(library.loaded).toBe(true);
  });
});
