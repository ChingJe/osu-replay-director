// A theme field or an option that a later version adds, and fills in at reading, is not a change
// of a project made before it.
import { describe, expect, it } from 'vitest';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { layoutPresetPartsWithAddedOptions } from '../src/stored-looks/added-options.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { RELEASED_TUNING } from './released-tuning.ts';

const CONTEXT = {
  structure: { gameplay: null, scenes: {}, videoEnd: 0 },
  frameMs: 1000 / 60,
  shape: 'horizontal' as const,
};
const OWN = '#123456';

const labels = (
  saved: LayoutPresetParts,
  had: LayoutPresetParts,
  now: LayoutPresetParts,
  older = BUILTIN_STYLES,
): string[] => {
  const made = madeChangesOf(saved, had, CONTEXT, older);
  return layoutPresetChanges(saved, now, CONTEXT, BUILTIN_STYLES, made).map(({ label }) => label);
};

const clip = (theme: object) => ({
  id: 'hud',
  kind: 'element',
  type: 'combo',
  styleId: 'mine',
  options: {},
  theme,
  disabled: false,
  replay: null,
  timing: { start: { to: 'videoStart', offset: 0 }, end: { duration: 1000 } },
});

const THEMED = {
  'a card': (theme: object) => ({
    scenes: {
      playerCard: [],
      beatmapCard: [],
      results: [{ styleId: 'mine', options: {}, theme }],
    },
  }),
  'the thumbnail': (theme: object) => ({
    thumb: { styleId: 'mine', options: {}, theme, styleHidden: false, layers: [] },
  }),
  'a track': (theme: object) => ({
    tracks: {
      video: [
        {
          id: 'own',
          kind: 'video',
          name: 'Own',
          group: null,
          disabled: false,
          clips: [clip(theme)],
        },
      ],
      audio: [],
      groups: [],
      links: [],
    },
  }),
} as unknown as Record<string, (theme: object) => LayoutPresetParts>;

describe.each(Object.entries(THEMED))('a theme field added later, of %s', (_, parts) => {
  it.each([
    ['classic', CLASSIC_THEME],
    ['director', DIRECTOR_THEME],
  ])('changes nothing when it is filled in as the %s theme has it', (_id, base) => {
    const saved = parts(base);
    const full = { ...base, accent: OWN };
    const { letterSpacing, ...text } = full.text;
    const older = { ...full, text };
    expect(labels(saved, parts(older), parts(older))).toEqual([]);
    expect(labels(saved, parts(older), parts(full))).toEqual([]);
    const changed = { ...full, text: { ...full.text, letterSpacing: letterSpacing + 0.01 } };
    expect(labels(saved, parts(older), parts(changed))).toHaveLength(1);
  });
});

const results = BUILTIN_STYLES.styles.find(
  (style) => style.type === 'results' && style.options.some(({ key }) => key === 'credit'),
)!;
const toggle = results.options.find((spec) => spec.kind === 'boolean' && spec.key !== 'credit')!;

const card = (options: object): LayoutPresetParts =>
  ({
    scenes: { playerCard: [], beatmapCard: [], results: [{ styleId: results.id, options }] },
  }) as never;

describe('an option added later', () => {
  it.each([
    ['filled in with the default of the style', toggle.key, toggle.default as boolean],
    ['filled in with what its absence meant', 'credit', false],
  ])('changes nothing, %s', (_, key, filled) => {
    const older = createStyleRegistry(
      BUILTIN_STYLES.styles.map((style) =>
        style === results
          ? { ...style, options: style.options.filter((spec) => spec.key !== key) }
          : style,
      ),
    );
    const read = (parts: LayoutPresetParts) =>
      layoutPresetPartsWithAddedOptions({ ...parts }, BUILTIN_STYLES) as LayoutPresetParts;
    const other = results.options.find(
      (spec) => spec.kind === 'boolean' && spec.key !== key && spec.key !== 'credit',
    )!;
    const [only] = read(card({ [other.key]: !other.default })).scenes!.results;
    const now = only!.options as Record<string, unknown>;
    const { [key]: _later, ...stored } = now;
    const saved = read(card({}));
    const told = (value: unknown) =>
      labels(saved, card(stored), card({ ...stored, [key]: value }), older);
    expect(told(filled)).toEqual([]);
    expect(told(!filled)).toEqual(['Results options']);
  });
});

const cursor = (auto: object): LayoutPresetParts => ({ cursor: { auto: auto as never } });

describe('a tuning field of Auto’s cursor added later', () => {
  it('changes nothing when it is filled in with its default', () => {
    const saved = cursor({ style: 'lazer', seed: 1, tuning: RELEASED_TUNING });
    const { leanTime, ...tuning } = RELEASED_TUNING;
    const had = cursor({ style: 'lazer', seed: 2, tuning });
    const now = (value: number) =>
      cursor({ style: 'lazer', seed: 2, tuning: { ...tuning, leanTime: value } });
    expect(labels(saved, had, now(leanTime))).toEqual([]);
    expect(labels(saved, had, now(leanTime + 1))).toEqual(['Auto cursor options']);
  });
});
