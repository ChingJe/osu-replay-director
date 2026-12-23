import { describe, expect, it } from 'vitest';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { tracksChange } from '../src/layout-presets/tracks-changes.ts';
import { sameData } from '../src/same-data.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { TRACKS_CONTEXT } from './tracks-context.ts';

/** `tracks` with what `change` does to the options of its element clip number `index`. */
function changed(
  tracks: Readonly<LayoutPresetTracks>,
  index: number,
  change: (options: Record<string, unknown>) => void,
): LayoutPresetTracks {
  const copy = structuredClone(tracks) as LayoutPresetTracks;
  change(savedElementClips(copy)[index]!.options as Record<string, unknown>);
  return copy;
}

const defaultsOf = ({ styleId }: LayoutPresetElementClip): Record<string, unknown> =>
  defaultOptions(BUILTIN_STYLES.get(styleId)!.options);

describe.each(BUILTIN_LAYOUT_PRESETS)('a project made with $name', ({ parts: { tracks } }) => {
  it('is not modified by an option its clips were stored without, only by one with another value', () => {
    for (const [index, clip] of savedElementClips(tracks).entries()) {
      const defaults = defaultsOf(clip);
      for (const [key, value] of Object.entries(clip.options)) {
        const label = `${clip.styleId} ${key}`;
        const without = changed(tracks, index, (options) => delete options[key]);
        const isDefault = sameData(value, defaults[key]);
        const change = tracksChange(tracks, without, TRACKS_CONTEXT);
        // Without a value the layout preset set itself the clip is drawn otherwise.
        expect(change, label).toBe(isDefault ? null : '1 track changed');
        if (isDefault) expect(tracksChange(without, tracks, TRACKS_CONTEXT), label).toBeNull();
        if (typeof value !== 'boolean') continue;
        const other = changed(tracks, index, (options) => {
          options[key] = !value;
        });
        expect(tracksChange(tracks, other, TRACKS_CONTEXT), label).toBe('1 track changed');
      }
    }
  });
});
