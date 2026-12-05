/**
 * The two rows of Settings › Playback that say which layout preset new projects start from: the
 * list (`Default`, the built-in layout presets and the user's that have tracks; what is gone shows
 * as `Default`), and the two rows of Video export that the layout preset's own rules grey out.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, DEFAULT_YOUTUBE_TEMPLATES } from '@ord/core';
import type { LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { TimelineRules } from '@ord/core/edit';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { ownRulesOf, startChoiceOf } from '../src/settings/start-rows.ts';

function stored(id: string, name: string, parts: LayoutPresetParts): StoredLayoutPreset {
  return { id, modifiedAt: 0, layoutPreset: newLayoutPreset(name, parts, '1.0.0', null) };
}

const RULES = DEFAULT_TIMELINE_RULES as TimelineRules;
const MINE = stored('7', 'Mine', { tracks: DEFAULT_PRESET_TRACKS, timeline: RULES });
const PLAIN = stored('8', 'Plain', { tracks: DEFAULT_PRESET_TRACKS });
/** A layout preset of a thumbnail's style alone: no look to start a project from. */
const THUMBNAIL = stored('9', 'Thumbnail', { youtube: DEFAULT_YOUTUBE_TEMPLATES });

const labels = (options: readonly { label: string }[]): string[] =>
  options.map((option) => option.label);

describe('the list of the layout preset new projects start from', () => {
  it('has Default, the seven built-in layout presets and the user’s that have tracks', () => {
    const { options } = startChoiceOf(null, [MINE, THUMBNAIL, PLAIN]);
    expect(BUILTIN_LAYOUT_PRESETS).toHaveLength(7);
    expect(options[0]).toEqual({ value: 'default', label: 'Default' });
    expect(options.slice(1, 8).map((option) => option.value)).toEqual(
      BUILTIN_LAYOUT_PRESETS.map((preset) => preset.id),
    );
    expect(options.slice(8)).toEqual([
      { value: 'layoutPreset:7', label: 'Mine' },
      { value: 'layoutPreset:8', label: 'Plain' },
    ]);
    expect(labels(options)).not.toContain('Thumbnail');
  });

  it('shows Default when none is chosen', () => {
    expect(startChoiceOf(null, [MINE]).value).toBe('default');
  });

  it('shows the layout preset chosen, a built-in one or the user’s, by the name it has now', () => {
    expect(startChoiceOf({ id: 'builtin:showcase', name: 'Showcase' }, []).value).toBe(
      'builtin:showcase',
    );
    const renamed = stored('7', 'Renamed', { tracks: DEFAULT_PRESET_TRACKS });
    const choice = startChoiceOf({ id: 'layoutPreset:7', name: 'Mine' }, [renamed]);
    expect(choice.value).toBe('layoutPreset:7');
    expect(choice.options.find((option) => option.value === choice.value)!.label).toBe('Renamed');
  });

  it('shows Default once the layout preset chosen is deleted, as the next project starts from it', () => {
    const choice = startChoiceOf({ id: 'layoutPreset:7', name: 'Mine' }, [PLAIN]);
    expect(choice.value).toBe('default');
    expect(labels(choice.options)).not.toContain('Mine');
    // A built-in layout preset this version has not got is gone as well.
    expect(startChoiceOf({ id: 'builtin:vanished', name: 'Gone' }, []).value).toBe('default');
  });

  it('shows the layout preset chosen by the name it was chosen with while the list is not read', () => {
    const choice = startChoiceOf({ id: 'layoutPreset:7', name: 'Mine' }, null);
    expect(choice.value).toBe('layoutPreset:7');
    expect(choice.options.find((option) => option.value === choice.value)!.label).toBe('Mine');
  });

  it('shows the id of a layout preset remembered without a name, while the list is not read', () => {
    const choice = startChoiceOf({ id: 'layoutPreset:7', name: '' }, null);
    expect(choice.options.find((option) => option.value === choice.value)!.label).toBe(
      'layoutPreset:7',
    );
  });

  it('still shows the one chosen when it has lost its tracks since', () => {
    const choice = startChoiceOf({ id: 'layoutPreset:9', name: 'Thumbnail' }, [THUMBNAIL]);
    expect(choice.value).toBe('layoutPreset:9');
  });
});

describe('the rows of Video export that a layout preset’s own rules grey out', () => {
  it('are off for the user’s layout preset new projects start from, when it has rules of its own, and name it', () => {
    expect(ownRulesOf({ id: 'layoutPreset:7', name: 'Old name' }, [MINE])).toBe('Mine');
  });

  it('are on for a layout preset without rules, a built-in one, Default, or while the list is not read', () => {
    expect(ownRulesOf({ id: 'layoutPreset:8', name: 'Plain' }, [PLAIN])).toBeNull();
    expect(ownRulesOf({ id: 'builtin:showcase', name: 'Showcase' }, [MINE])).toBeNull();
    expect(ownRulesOf(null, [MINE])).toBeNull();
    expect(ownRulesOf({ id: 'layoutPreset:7', name: 'Mine' }, null)).toBeNull();
    // Deleted: new projects start from Default, whose rules the rows give.
    expect(ownRulesOf({ id: 'layoutPreset:7', name: 'Mine' }, [PLAIN])).toBeNull();
  });
});
