/**
 * The two rows of Settings › Playback that say which layout preset new projects start from: the
 * list (`Default`, the built-in layout presets and the user's that have tracks; what is gone shows
 * as `Default`), and the two rows of Video export that the layout preset's own rules grey out.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { samplePairPreset } from '../../../test-support/layout-presets.ts';
import { describe, expect, it, vi } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, DEFAULT_YOUTUBE_TEMPLATES, layoutPresetOfShape } from '@ord/core';
import type { LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { TimelineRules } from '@ord/core/edit';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_AUTO_PLAY, DEFAULT_SKIN_ID } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { startSeedOf } from '../src/layout-presets/start-seed.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import { resetTip } from '../src/project/skin-gameplay.ts';
import { BUILDERS } from '../src/settings/settings-builders.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { startSettingsLoader } from '../src/settings/settings-loader.ts';
import {
  CURSOR_PART_ROWS,
  GREYED_ROWS,
  SKIN_PART_ROWS,
  chooseStart,
  ownCursorOf,
  ownRulesOf,
  ownSkinOf,
  ownValueReason,
  startChoiceOf,
} from '../src/settings/start-rows.ts';
import { installFakeDom } from './fake-dom.ts';

function stored(id: string, name: string, parts: LayoutPresetParts): StoredLayoutPreset {
  return { id, modifiedAt: 0, layoutPreset: newLayoutPreset(name, parts, '1.0.0', null) };
}

const RULES = DEFAULT_TIMELINE_RULES as TimelineRules;
const MINE = stored('7', 'Mine', { tracks: DEFAULT_PRESET_TRACKS, timeline: RULES });
const PLAIN = stored('8', 'Plain', { tracks: DEFAULT_PRESET_TRACKS });
/** The gameplay a layout preset's skin part keeps (the settings' look, but for the skip of the intro). */
const DEFAULT_GAMEPLAY = {
  cursorSize: 1,
  automaticCursorSize: false,
  hideHit300: true,
  ignoreBeatmapColours: false,
  ignoreBeatmapSkin: false,
  ignoreBeatmapHitsounds: false,
  skipIntro: true,
};

/** A layout preset of a thumbnail's style alone: no look to start a project from. */
const THUMBNAIL = stored('9', 'Thumbnail', { youtube: DEFAULT_YOUTUBE_TEMPLATES });

const labels = (options: readonly { label: string }[]): string[] =>
  options.map((option) => option.label);

describe('the list of the layout preset new projects start from', () => {
  it('has Default, the ten built-in horizontal layout presets and the user’s that have tracks', () => {
    const { options } = startChoiceOf(null, [MINE, THUMBNAIL, PLAIN]);
    const horizontal = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === undefined);
    expect(horizontal).toHaveLength(10);
    expect(options[0]).toEqual({ value: 'default', label: 'Default' });
    expect(options.slice(1, 11).map((option) => option.value)).toEqual(
      horizontal.map((preset) => preset.id),
    );
    expect(options.slice(11)).toEqual([
      { value: 'layoutPreset:7', label: 'Mine' },
      { value: 'layoutPreset:8', label: 'Plain' },
    ]);
    expect(labels(options)).not.toContain('Thumbnail');
  });

  it('has none for vertical videos, also when one took the place of the one chosen', () => {
    const tall = { ...MINE, layoutPreset: layoutPresetOfShape(MINE.layoutPreset, 'vertical') };
    const chosen = { id: 'layoutPreset:7', name: 'Mine' };
    const { options, value } = startChoiceOf(chosen, [tall, PLAIN]);
    expect(labels(options)).not.toContain('Mine');
    expect(value).toBe('default');
    expect(ownRulesOf(chosen, [MINE])).toBe('Mine');
    expect(ownRulesOf(chosen, [tall])).toBeNull();
  });

  it('has none for videos of two plays, and no rows of one that was chosen', () => {
    const pair = { ...MINE, layoutPreset: samplePairPreset('Pair') };
    const chosen = { id: 'layoutPreset:7', name: 'Pair' };
    for (const shape of ['horizontal', 'vertical'] as const) {
      const { options, value } = startChoiceOf(chosen, [pair, PLAIN], shape);
      expect(labels(options)).not.toContain('Pair');
      expect(options.filter((option) => option.value.endsWith('-of-two'))).toEqual([]);
      expect(value).toBe('default');
      expect(startChoiceOf({ id: 'builtin:arc-of-two', name: 'Arc' }, [], shape).value).toBe(
        'default',
      );
    }
    expect([ownRulesOf, ownSkinOf, ownCursorOf].map((own) => own(chosen, [pair]))).toEqual([
      null,
      null,
      null,
    ]);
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

describe('the list of the layout preset new vertical versions start from', () => {
  const TALL: StoredLayoutPreset = {
    ...PLAIN,
    layoutPreset: layoutPresetOfShape(PLAIN.layoutPreset, 'vertical'),
  };
  const FLAT: StoredLayoutPreset = {
    ...THUMBNAIL,
    layoutPreset: layoutPresetOfShape(THUMBNAIL.layoutPreset, 'vertical'),
  };

  it('has the look of the 16:9 project, the seven built-in vertical ones and the user’s vertical ones', () => {
    const { options, value } = startChoiceOf(null, [MINE, FLAT, TALL], 'vertical');
    expect(labels(options)).toEqual([
      'The look of the 16:9 project',
      'Arc Vertical',
      'Block Vertical',
      'Hairline Vertical',
      'Arcade Vertical',
      'Riso Vertical',
      'Visor Vertical',
      'Facet Vertical',
      'Plain',
    ]);
    expect(value).toBe('default');
  });

  it('shows the first when the one chosen is gone or horizontal by now, and forgets with it only its own', () => {
    const chosen = { id: 'layoutPreset:8', name: 'Plain' };
    expect(startChoiceOf(chosen, [TALL], 'vertical').value).toBe('layoutPreset:8');
    expect(startChoiceOf(chosen, null, 'vertical').value).toBe('layoutPreset:8');
    for (const presets of [[], [PLAIN]]) {
      expect(startChoiceOf(chosen, presets, 'vertical').value).toBe('default');
    }
    const { options } = startChoiceOf(null, [TALL], 'vertical');
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    chooseStart(options, 'layoutPreset:8', 'vertical');
    expect(selectedLayoutPreset('vertical')).toEqual(chosen);
    chooseStart(options, 'default', 'vertical');
    expect(selectedLayoutPreset('vertical')).toBeNull();
    expect(selectedLayoutPreset()?.id).toBe('builtin:showcase');
    forgetLayoutPreset();
  });

  it('is a row beside the other one, each with its own choice', () => {
    installFakeDom();
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    rememberLayoutPreset({ id: 'builtin:riso-vertical', name: 'Riso Vertical' }, 'vertical');
    const ctx = { data: { layoutPresets: [] } } as unknown as SettingsContext;
    const shown = (id: string): string =>
      BUILDERS[id]!.build(ctx).querySelector('button')!.textContent;
    expect(shown('start-layout-preset')).toBe('Showcase');
    expect(shown('start-vertical-layout-preset')).toBe('Riso Vertical');
    for (const shape of ['horizontal', 'vertical'] as const) forgetLayoutPreset(shape);
    vi.unstubAllGlobals();
  });

  it('is shown again, as the other one is, when the layout presets are read and when they change', async () => {
    let changed = (): void => {};
    vi.stubGlobal('window', {
      ord: {
        invoke: async (channel: string) =>
          channel === 'layoutPresets.list'
            ? { ok: true, value: [TALL] }
            : { ok: false, error: { code: 'INTERNAL', message: channel } },
        on: (event: string, listener: () => void) => {
          if (event === 'layoutPresets.changed') changed = listener;
          return () => {};
        },
      },
    });
    const refreshRow = vi.fn();
    const data = { failures: new Map(), layoutPresets: null };
    const { signal } = new AbortController();
    const ctx = { data, prefs: () => DEFAULT_PREFS, signal, refreshRow, report: () => {} };
    startSettingsLoader(ctx as unknown as SettingsContext)('playback');
    const shownAgain = () =>
      vi.waitFor(() => {
        const rows = refreshRow.mock.calls.map(([id]) => id);
        expect(rows).toContain('start-layout-preset');
        expect(rows).toContain('start-vertical-layout-preset');
      });
    await shownAgain();
    expect(data.layoutPresets).toEqual([TALL]);
    refreshRow.mockClear();
    changed();
    await shownAgain();
    vi.unstubAllGlobals();
  });
});

describe('the list of the layout preset new comparisons start from', () => {
  const PAIR = { ...MINE, id: '10', layoutPreset: samplePairPreset('Pair') };
  const TALL_PAIR = {
    ...PAIR,
    id: '11',
    layoutPreset: { ...samplePairPreset('Tall pair'), shape: 'vertical' as const },
  };

  it('has the look of new projects, the seven built-in ones of two plays and the user’s horizontal ones', () => {
    const { options, value } = startChoiceOf(null, [MINE, PAIR, TALL_PAIR], 'comparison');
    expect(labels(options)).toEqual([
      'The look of new projects',
      'Arc',
      'Block',
      'Hairline',
      'Arcade',
      'Riso',
      'Visor',
      'Facet',
      'Pair',
    ]);
    expect(options.slice(1, 8).every(({ value: id }) => id.endsWith('-of-two'))).toBe(true);
    expect(value).toBe('default');
  });

  it('is a row of its own, whose choice changes neither of the others', () => {
    installFakeDom();
    const ctx = { data: { layoutPresets: [PAIR] } } as unknown as SettingsContext;
    const shown = (id: string): string =>
      BUILDERS[id]!.build(ctx).querySelector('button')!.textContent;
    expect(shown('start-comparison-layout-preset')).toBe('The look of new projects');
    const { options } = startChoiceOf(null, [PAIR], 'comparison');
    chooseStart(options, 'builtin:block-of-two', 'comparison');
    expect(selectedLayoutPreset('comparison')).toEqual({
      id: 'builtin:block-of-two',
      name: 'Block',
    });
    expect(shown('start-comparison-layout-preset')).toBe('Block');
    expect([selectedLayoutPreset(), selectedLayoutPreset('vertical')]).toEqual([null, null]);
    chooseStart(options, 'default', 'comparison');
    expect(selectedLayoutPreset('comparison')).toBeNull();
    vi.unstubAllGlobals();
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

describe('the rows of Playback that a layout preset’s skin and cursor give new projects', () => {
  const SKIN_PART = { name: 'Some skin', gameplay: DEFAULT_GAMEPLAY };
  const WITH_SKIN = stored('11', 'With skin', { tracks: DEFAULT_PRESET_TRACKS, skin: SKIN_PART });
  const WITH_CURSOR = stored('12', 'With cursor', {
    tracks: DEFAULT_PRESET_TRACKS,
    cursor: { auto: DEFAULT_AUTO_PLAY.cursor } as never,
  });
  const WITH_BOTH = stored('13', 'Both', {
    tracks: DEFAULT_PRESET_TRACKS,
    skin: SKIN_PART,
    cursor: { auto: DEFAULT_AUTO_PLAY.cursor } as never,
  });

  it('are the eight rows for a skin part and Default Auto cursor for a cursor part, naming the layout preset', () => {
    expect(ownSkinOf({ id: 'layoutPreset:11', name: 'x' }, [WITH_SKIN])).toBe('With skin');
    expect(ownCursorOf({ id: 'layoutPreset:11', name: 'x' }, [WITH_SKIN])).toBeNull();
    expect(ownCursorOf({ id: 'layoutPreset:12', name: 'x' }, [WITH_CURSOR])).toBe('With cursor');
    expect(ownSkinOf({ id: 'layoutPreset:12', name: 'x' }, [WITH_CURSOR])).toBeNull();
    const both = { id: 'layoutPreset:13', name: 'x' };
    expect([ownSkinOf(both, [WITH_BOTH]), ownCursorOf(both, [WITH_BOTH])]).toEqual([
      'Both',
      'Both',
    ]);
  });

  it('are not greyed for Default, a built-in layout preset, a layout preset with neither part, one that is gone or while the list is not read', () => {
    for (const own of [ownSkinOf, ownCursorOf]) {
      expect(own(null, [WITH_BOTH])).toBeNull();
      expect(own({ id: 'builtin:showcase', name: 'Showcase' }, [WITH_BOTH])).toBeNull();
      expect(own({ id: 'layoutPreset:8', name: 'Plain' }, [PLAIN, WITH_BOTH])).toBeNull();
      expect(own({ id: 'layoutPreset:99', name: 'Gone' }, [WITH_BOTH])).toBeNull();
      expect(own({ id: 'layoutPreset:13', name: 'Both' }, null)).toBeNull();
    }
  });

  it('say why in the tip of the row, as the two rows of Video export do', () => {
    expect(ownValueReason('With skin')).toBe(
      '“With skin” has its own value. Change it in a project and save the layout preset.',
    );
    expect(ownValueReason(null)).toBeNull();
  });

  it('are the eight rows and the Auto cursor row, and never Background dim or the beatmap’s video', () => {
    expect([...SKIN_PART_ROWS].sort()).toEqual(
      [
        'automatic-cursor-size',
        'cursor-size',
        'ignore-beatmap-colours',
        'ignore-beatmap-hitsounds',
        'ignore-beatmap-skin',
        'show-hit300',
        'skin',
        'skip-intro',
      ].sort(),
    );
    expect(CURSOR_PART_ROWS).toEqual(['auto-cursor']);
    for (const row of GREYED_ROWS) {
      expect(['background-dim', 'beatmap-video']).not.toContain(row);
    }
    // Every row that is greyed has a builder that says so.
    for (const id of [...SKIN_PART_ROWS, ...CURSOR_PART_ROWS]) {
      expect(BUILDERS[id]?.off, id).toBeTypeOf('function');
    }
    expect(BUILDERS['background-dim']?.off).toBeUndefined();
    expect(BUILDERS['beatmap-video']?.off).toBeUndefined();
  });
});

describe('what a new project’s clips start with', () => {
  const SKINS = [
    { id: 'imported:some', name: 'Some skin', builtin: false, readOnly: false },
  ] as unknown as SkinInfo[];
  const SETTINGS_PREFS = { ...DEFAULT_PREFS, skinId: 'imported:settings' };
  const preset = (skin: string): StoredLayoutPreset =>
    stored('21', 'Skinned', {
      tracks: DEFAULT_PRESET_TRACKS,
      skin: { name: skin, gameplay: { ...DEFAULT_GAMEPLAY, cursorSize: 1.3 } },
    });
  const chosen = { id: 'layoutPreset:21', name: 'Skinned' };

  it('is the layout preset’s skin part when new projects start from one that has it', () => {
    const seed = startSeedOf(SETTINGS_PREFS, chosen, [preset('Some skin')], SKINS);
    expect(seed.look.skinId).toBe('imported:some');
    expect(seed.look.cursorSize).toBe(1.3);
  });

  it('is the settings’ otherwise: Default, no skin part, or nothing read yet', () => {
    const settings = playfieldSeed(SETTINGS_PREFS);
    expect(startSeedOf(SETTINGS_PREFS, null, [preset('Some skin')], SKINS)).toEqual(settings);
    expect(
      startSeedOf(SETTINGS_PREFS, { id: 'layoutPreset:8', name: 'Plain' }, [PLAIN], SKINS),
    ).toEqual(settings);
    expect(startSeedOf(SETTINGS_PREFS, chosen, null, SKINS)).toEqual(settings);
    expect(startSeedOf(SETTINGS_PREFS, chosen, [preset('Some skin')], null)).toEqual(settings);
  });

  it('is the layout preset’s gameplay look with the default skin when the library lacks its skin, as a new project is made', () => {
    const seed = startSeedOf(SETTINGS_PREFS, chosen, [preset('Not there')], SKINS);
    expect(seed.look.skinId).toBe(DEFAULT_SKIN_ID);
    expect(seed.look.cursorSize).toBe(1.3);
    expect(seed.look.skinId).not.toBe(SETTINGS_PREFS.skinId);
  });

  it('gives the reset its tip: the same, or what to reset to', () => {
    expect(resetTip(true)).toBe('Same as what new projects start with');
    expect(resetTip(false)).toBe('Reset to what new projects start with');
  });
});
