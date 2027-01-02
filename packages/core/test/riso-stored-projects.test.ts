// A project made with Riso on its cream paper holds that theme and the earlier blue: opening it
// must not list it as changed from the layout preset.
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { resolveStoredOptions } from '../src/scenes/stored-options.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { withThemeItem } from '../src/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';

const CONTEXT = {
  structure: { gameplay: null, scenes: {}, videoEnd: 0 },
  frameMs: 1000 / 60,
  shape: 'horizontal' as const,
};

interface Look {
  styleId?: string;
  options?: Readonly<Record<string, unknown>>;
  theme?: ComponentTheme;
}

/** `value` with `change` made to every object and string in it, the parts before the whole. */
function rewritten(value: unknown, change: (value: unknown) => unknown): unknown {
  if (Array.isArray(value)) return change(value.map((item) => rewritten(item, change)));
  if (typeof value !== 'object' || value === null) return change(value);
  const fields = Object.entries(value).map(([key, field]) => [key, rewritten(field, change)]);
  return change(Object.fromEntries(fields));
}

/** The parts as they were stored then: every option written out, cream and the earlier blue. */
function stored(parts: Readonly<LayoutPresetParts>): LayoutPresetParts {
  const whole = rewritten(parts, (value) => {
    const { styleId, options } = (value ?? {}) as Look;
    const style = styleId === undefined ? undefined : BUILTIN_STYLES.get(styleId);
    if (style === undefined || options === undefined) return value;
    return { ...(value as object), options: resolveStoredOptions(style, options).values };
  });
  return rewritten(whole, (value) => {
    if (value === '#2a55e6') return '#2f5bea';
    const theme = value as Partial<ComponentTheme> | null;
    return theme?.baseId === 'riso-2' ? structuredClone(BUILTIN_THEMES.riso) : value;
  }) as LayoutPresetParts;
}

const presetParts = (id: string): LayoutPresetParts =>
  BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === id)!.parts;

describe.each(['builtin:riso', 'builtin:riso-vertical'])('a stored project of %s', (id) => {
  const preset = presetParts(id);
  const project = stored(preset);
  const listed = (now: LayoutPresetParts, made = madeChangesOf(project, project, CONTEXT)) =>
    layoutPresetChanges(preset, now, CONTEXT, BUILTIN_STYLES, made).map(({ label }) => label);

  it('holds what was stored then, in its elements, three cards and thumbnail', () => {
    const text = JSON.stringify(project);
    expect(text).not.toContain('riso-2');
    expect(text).toContain('#2f5bea');
    expect(Object.keys(project.scenes!)).toEqual(['playerCard', 'beatmapCard', 'results']);
    expect(project.thumb!.theme).toEqual(BUILTIN_THEMES.riso);
  });

  it('is not listed as changed, with or without a record of its making', () => {
    expect(listed(project)).toEqual([]);
    expect(layoutPresetChanges(preset, project, CONTEXT)).toEqual([]);
  });

  it('is listed as changed when it is the preset that was stored then', () => {
    const changes = (now: LayoutPresetParts) =>
      layoutPresetChanges(project, now, CONTEXT).map(({ label }) => label);
    expect(changes(project)).toEqual([]);
    expect(changes(preset)).toEqual([
      'Player card theme',
      'Beatmap card theme',
      'Results theme',
      'Elements & tracks',
      'Thumbnail theme',
    ]);
  });

  it('is listed when only its old blue was put to today’s', () => {
    const reset = rewritten(project, (value) =>
      value === '#2f5bea' ? '#2a55e6' : value,
    ) as LayoutPresetParts;
    const changes = layoutPresetChanges(project, reset, CONTEXT).map(({ label }) => label);
    expect(changes).toEqual(['Elements & tracks']);
  });

  it('still lists a theme that was edited, and another look’s', () => {
    const edited = withThemeItem(structuredClone(BUILTIN_THEMES.riso), 'accent', '#123456');
    for (const theme of [edited, BUILTIN_THEMES.arc]) {
      const changed = rewritten(project, (value) =>
        (value as Partial<ComponentTheme> | null)?.baseId === 'riso' ? theme : value,
      ) as LayoutPresetParts;
      expect(listed(changed)).toEqual([
        'Player card theme',
        'Beatmap card theme',
        'Results theme',
        'Elements & tracks',
        'Thumbnail theme',
      ]);
    }
  });

  it('still lists a colour of the health bar that was picked', () => {
    const changed = rewritten(project, (value) =>
      value === '#2f5bea' ? '#123456' : value,
    ) as LayoutPresetParts;
    expect(listed(changed)).toEqual(['Elements & tracks']);
  });
});
