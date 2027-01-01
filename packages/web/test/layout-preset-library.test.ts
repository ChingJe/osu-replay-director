/** The page's copy of the layout preset library: its reads, and who it tells. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { layoutPresetOfShape } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { sampleLayoutPreset, samplePairPreset } from '../../../test-support/layout-presets.ts';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';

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

describe('a name that layout presets of two kinds have', () => {
  it('finds the one of the kind that is asked for, and is free where there is none', () => {
    bridge(() => Promise.resolve([]));
    const library = new LayoutPresetLibrary();
    const one = { id: 'one', modifiedAt: 0, layoutPreset: sampleLayoutPreset('Mine') };
    const two = { id: 'two', modifiedAt: 0, layoutPreset: samplePairPreset('mine') };
    const ONE = { shape: 'horizontal', plays: 1 } as const;
    const TWO = { shape: 'horizontal', plays: 2 } as const;
    for (const listed of [
      [one, two],
      [two, one],
    ]) {
      library.layoutPresets = listed;
      expect(library.findByName('Mine', ONE)?.id).toBe('one');
      expect(library.findByName('Mine', TWO)?.id).toBe('two');
    }
    library.layoutPresets = [one];
    expect(library.findByName('Mine', TWO)).toBeNull();
    expect(library.nameRefusal('Mine', TWO)).toBeNull();
    const tall = layoutPresetOfShape(one.layoutPreset, 'vertical');
    library.layoutPresets = [{ ...one, layoutPreset: tall }];
    expect(library.findByName('Mine', ONE)).toBeNull();
  });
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
