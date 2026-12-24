// The five fields of the text shadow as edits: what is stored, what is put back, that one clip's
// are its own, and that whatever reads a theme checks and keeps them.
import { describe, expect, it } from 'vitest';
import type { ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { themeItemsUsedBy } from '../src/edit/clip-theme.ts';
import { firstProblem } from '../src/field-checks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  editedThemeItems,
  themeItemOf,
  themeResetItems,
  withThemeItem,
  withThemeItemReset,
} from '../src/theme/theme-items.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { BUILTIN_THEMES, BUILTIN_THEME_IDS, checkComponentTheme } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';

const FIELDS = [
  'shadowOpacity',
  'shadowDistance',
  'shadowBlur',
  'shadowAngle',
  'shadowColour',
] as const;
const IDS: readonly ThemeItemId[] = [
  'textShadow',
  'shadowDistance',
  'shadowBlur',
  'shadowAngle',
  'shadowColour',
];

const set = (theme: ComponentTheme, ...items: [ThemeItemId, unknown][]): ComponentTheme =>
  items.reduce((now, [item, value]) => withThemeItem(now, item, value as number), theme);

const ALL = (theme: ComponentTheme) =>
  set(
    theme,
    ['textShadow', 0.57],
    ['shadowDistance', 0.07],
    ['shadowBlur', 0.11],
    ['shadowAngle', 200],
    ['shadowColour', '#12ab34'],
  );

const clip = (id: string, styleId: string, theme: ComponentTheme, start = 0): ElementClip =>
  element(id, 'score', start, 1000, { styleId, theme });

const edit = (clips: ElementClip[], item: ThemeItemId, value: unknown, of = ['a']) => {
  const start = timeline({ video: [videoTrack('v', clips)] });
  const made = ok(start, { op: 'setThemeItem', clips: of, item, value: value as number });
  return made.timeline.video[0]!.clips as ElementClip[];
};

describe('the text shadow of a theme', () => {
  it('has no field in any built-in theme, and takes the old strength for nothing new', () => {
    for (const id of BUILTIN_THEME_IDS) {
      for (const field of FIELDS) expect(BUILTIN_THEMES[id].text, id).not.toHaveProperty(field);
    }
    const before = BUILTIN_THEMES.classic;
    expect(set(before, ['textShadow', 0.1]).text.shadow).toBe(before.text.shadow);
  });

  it('is checked where a theme is read, angles as whole degrees', () => {
    const wrong = (field: string, value: unknown) =>
      firstProblem(() =>
        checkComponentTheme(
          { ...BUILTIN_THEMES.arc, text: { ...BUILTIN_THEMES.arc.text, [field]: value } },
          'theme',
        ),
      );
    expect(wrong('shadowOpacity', 1.01)).toContain('shadowOpacity');
    expect(wrong('shadowDistance', 0.3)).toContain('shadowDistance');
    expect(wrong('shadowBlur', -0.1)).toContain('shadowBlur');
    expect(wrong('shadowAngle', 45.5)).toContain('shadowAngle');
    expect(wrong('shadowAngle', 360)).toContain('shadowAngle');
    expect(wrong('shadowColour', 'black')).toContain('shadowColour');
    expect(wrong('shadowSpread', 1)).toContain('theme.text must be');
  });

  it('is put back whole by the strength row, the old strength with it, or part by part', () => {
    const old = {
      ...BUILTIN_THEMES.classic,
      text: { ...BUILTIN_THEMES.classic.text, shadow: 0 },
    };
    expect(editedThemeItems(old).map((item) => item.id)).toEqual(['textShadow']);
    const all = ALL(old);
    expect(editedThemeItems(all).map((item) => item.id)).toEqual(IDS);
    expect(themeResetItems('textShadow').items.map((item) => item.id)).toEqual(IDS);
    const part = withThemeItemReset(all, themeItemOf('shadowBlur')!);
    expect(part.text).not.toHaveProperty('shadowBlur');
    expect(part.text.shadowDistance).toBe(0.07);
    expect(part.text.shadow).toBe(0);
    const reset = ok(timeline({ video: [videoTrack('v', [clip('a', 'x:score.y', all)])] }), {
      op: 'resetThemeItems',
      clips: ['a'],
      item: 'textShadow',
    });
    expect((reset.timeline.video[0]!.clips[0] as ElementClip).theme).toEqual(
      BUILTIN_THEMES.classic,
    );
  });

  it('is one clip’s own', () => {
    const theme = BUILTIN_THEMES.arc;
    for (const item of IDS) {
      const value = item === 'shadowColour' ? '#12ab34' : item === 'shadowAngle' ? 200 : 0.21;
      const [changed, other] = edit(
        [clip('a', 'builtin:score.arc', theme), clip('b', 'builtin:score.arc', theme, 2000)],
        item,
        value,
      );
      expect(other!.theme, item).toEqual(theme);
      // A part of a shadow that has no strength draws nothing new, but is the clip's own.
      expect(changed!.theme, item).not.toEqual(theme);
    }
  });
});

describe('what is stored of a shadow', () => {
  const stored = (styleId: string, theme: ComponentTheme, item: ThemeItemId, value: unknown) =>
    edit([clip('a', styleId, theme)], item, value)[0]!.theme.text;

  it('takes the shown strength where the set shadow would not be the style’s own', () => {
    // Classic draws 70 % of its own, one pixel down and blurred by 4.
    const own = stored('builtin:score.small', BUILTIN_THEMES.classic, 'textShadow', 0.7);
    expect(own.shadowOpacity).toBe(0.7);
    expect(stored('builtin:score.arc', BUILTIN_THEMES.arc, 'textShadow', 0).shadowOpacity).toBe(0);
  });

  it('takes nothing for a 0 on a style that writes no shadow', () => {
    const bare = stored('builtin:score.visor', BUILTIN_THEMES.visor, 'textShadow', 0);
    expect(bare).not.toHaveProperty('shadowOpacity');
  });

  it('takes nothing for a 0 on a card whose only shadow is a second print', () => {
    for (const type of ['playerCard', 'beatmapCard'] as const) {
      const card = scene('a', 0, 3000, {
        scene: type,
        styleId: `builtin:${type}.riso`,
        theme: BUILTIN_THEMES.riso,
      });
      const start = timeline({ video: [videoTrack('v', [card])] });
      const made = ok(start, { op: 'setThemeItem', clips: ['a'], item: 'textShadow', value: 0 });
      const [after] = made.timeline.video[0]!.clips as SceneClip[];
      expect(after!.theme.text, type).not.toHaveProperty('shadowOpacity');
    }
  });

  it('takes nothing for a part that is what it stands at without it', () => {
    const defaults: [ThemeItemId, unknown][] = [
      ['shadowDistance', 0.08],
      ['shadowBlur', 0.15],
      ['shadowAngle', 45],
      ['shadowColour', '#000000'],
    ];
    const shadowed = set(BUILTIN_THEMES.arc, ['textShadow', 0.5]);
    for (const [item, value] of defaults) {
      for (const theme of [BUILTIN_THEMES.arc, shadowed]) {
        expect(stored('builtin:score.arc', theme, item, value), item).toEqual(theme.text);
      }
    }
  });

  it('can be changed on a style of a pack and on Freeze, and on nothing else', () => {
    const items = (of: Parameters<typeof themeItemsUsedBy>[0]) => {
      const used = themeItemsUsedBy(of, BUILTIN_STYLES);
      return IDS.filter((id) => used.has(id));
    };
    expect(items(clip('a', 'builtin:score.arc', BUILTIN_THEMES.arc))).toEqual(IDS);
    expect(items(element('b', 'skip', 0, 1000))).toEqual([]);
    const fail = { id: 'f', kind: 'fail', theme: BUILTIN_THEMES.arc } as never;
    expect(items({ ...(fail as object), style: 'freeze' } as never)).toEqual(IDS);
    expect(items({ ...(fail as object), style: 'classic' } as never)).toEqual([]);
  });
});

describe('the shadow in a layout folder', () => {
  it('comes back for the elements that have it and for no other', () => {
    const preset = structuredClone(
      builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === 'builtin:showcase')!),
    );
    const clips = preset.parts.tracks!.video.flatMap((track) =>
      'clips' in track ? track.clips : [],
    );
    for (const one of clips) if (one.type === 'combo') one.theme = ALL(one.theme);
    const { layout, unheld } = presetToLookFolder(preset);
    expect(unheld).toEqual([]);
    for (const field of FIELDS) expect(layout.theme).not.toHaveProperty(`text.${field}`);
    expect(readLayoutFile(structuredClone(layout)).problems).toEqual([]);
    const again = lookFolderToPreset(
      { layout, styles: new Map() },
      { appVersion: 'x', createdAt: 'y' },
    ) as unknown as typeof preset;
    const themes = again.parts.tracks!.video.flatMap((track) =>
      'clips' in track ? track.clips.map((one) => [one.type, one.theme] as const) : [],
    );
    expect(new Map(themes)).toEqual(new Map(clips.map((one) => [one.type, one.theme])));
  });
});
