/**
 * The files a layout preset packs: those the saved element clips name (in any look) and the
 * scenes, listed by the library, and only named when the user leaves them out or they are too
 * large. A preset with a file that is not in the library cannot be saved.
 */
import { describe, expect, it, vi } from 'vitest';
import { checkLayoutPreset } from '@ord/core';
import type { AssetInfo } from '@ord/core';
import { everythingSelected, layoutPresetTracksOf } from '@ord/core/edit';
import { newLayoutPreset, layoutPresetSavedTo } from '../src/layout-presets/layout-preset-look.ts';
import { editContext, newTimeline, withElement } from './project-fixtures.ts';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const { layoutPresetAssets } = await import('../src/assets/asset-catalogue.ts');

const PICTURE: AssetInfo = {
  sha256: 'a'.repeat(64),
  type: 'gif',
  name: 'wave.gif',
  bytes: 1234,
  durationMs: null,
  lastUsedMs: 0,
};
const LIBRARY = new Map([[PICTURE.sha256, PICTURE]]);

/** The tracks of a time line with a picture of the library on it, and those of one without. */
function tracksOf(withPicture: boolean) {
  const base = newTimeline();
  const timeline = withPicture ? withElement(base, 'image', PICTURE.sha256).timeline : base;
  return layoutPresetTracksOf({
    timeline,
    selection: everythingSelected(timeline),
    keepKeyframes: true,
    context: editContext(),
  }).tracks;
}

describe('the files of the tracks of a layout preset', () => {
  it('are packed by the layout preset, which cannot be saved without one of them', () => {
    const parts = { tracks: tracksOf(true) };
    const assets = layoutPresetAssets(parts, LIBRARY)!;
    // A layout preset packs the file's kind, name and size, not how long it plays or when it was used.
    const { durationMs: _length, lastUsedMs: _used, ...packed } = PICTURE;
    expect(assets).toEqual([{ ...packed, packed: true }]);
    const layoutPreset = newLayoutPreset('Mine', parts, '0.1.0', null, assets);
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    expect(layoutPresetAssets(parts, new Map())).toBeNull();
    // Saved again without the picture, the layout preset no longer packs it.
    const saved = layoutPresetSavedTo(layoutPreset, { tracks: tracksOf(false) }, []);
    expect(saved.assets).toEqual([]);
    expect(layoutPresetSavedTo(layoutPreset, parts, assets).assets).toEqual(assets);
  });

  it('are only named when the user unticks them: the layout preset stays valid', () => {
    const parts = { tracks: tracksOf(true) };
    const none = layoutPresetAssets(parts, LIBRARY, new Set([PICTURE.sha256]))!;
    expect(none.map((asset) => asset.packed)).toEqual([false]);
    const layoutPreset = newLayoutPreset('Mine', parts, '0.1.0', null, none);
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    // A file over the limit is named whether or not it was left out; a hash not used changes nothing.
    const big = new Map([[PICTURE.sha256, { ...PICTURE, bytes: 301 * 1024 * 1024 }]]);
    expect(layoutPresetAssets(parts, big)!.map((asset) => asset.packed)).toEqual([false]);
    expect(
      layoutPresetAssets(parts, LIBRARY, new Set(['z'.repeat(64)]))!.map((a) => a.packed),
    ).toEqual([true]);
  });
});
