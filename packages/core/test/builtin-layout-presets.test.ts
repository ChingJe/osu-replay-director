import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import { checkVideoLayout } from '../src/layout/check-layout.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-preset/builtin-layout-presets.ts';
import { applyBuiltinLayoutPreset } from '../src/layout-preset/builtin-layout-preset.ts';
import { SETS } from '../src/style-pack/builtin/sets/index.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { checkJobScenes } from '../src/scenes/check-scene-choices.ts';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { DIRECTOR_THEME, checkComponentTheme } from '../src/theme/theme.ts';

describe('the built-in presets', () => {
  it('are Stable+, Showcase, a preset for each set of styles and No HUD, with stored layouts that keep the playfield', () => {
    expect(BUILTIN_LAYOUT_PRESETS.map((preset) => preset.id)).toEqual([
      'builtin:stable-plus',
      'builtin:showcase',
      ...SETS.map((tokens) => `builtin:${tokens.id}`),
      'builtin:no-hud',
    ]);
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      expect(firstProblem(() => checkVideoLayout(preset.layout, 'layout', null))).toBeNull();
      expect(firstProblem(() => checkComponentTheme(preset.theme, 'theme'))).toBeNull();
      expect(Object.keys(preset.scenes).sort()).toEqual([...SCENE_KINDS].sort());
      const ids = preset.layout.elements.map((element) => element.id);
      expect(ids).toContain('playfield');
      expect(ids).toContain('countdown');
    }
  });

  it('apply as resolved looks an export job accepts', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
      expect(
        firstProblem(() => checkVideoLayout(applied.layout, 'layout', BUILTIN_STYLES)),
      ).toBeNull();
      expect(
        firstProblem(() => checkJobScenes(applied.scenes, 'scenes', BUILTIN_STYLES)),
      ).toBeNull();
    }
  });

  it('draw every element and scene in the style they name', () => {
    const preset = (id: string) => BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
    const [stablePlus, showcase, noHud] = ['stable-plus', 'showcase', 'no-hud'].map((id) =>
      preset(`builtin:${id}`),
    );
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
      expect(applied.warnings.elements).toEqual([]);
      expect(applied.layout.elements.map((element) => element.styleId)).toEqual(
        preset.layout.elements.map((element) => element.styleId),
      );
    }
    const plus = applyBuiltinLayoutPreset(stablePlus!, BUILTIN_STYLES);
    expect(plus.layout.elements.find((element) => element.id === 'pp')).toMatchObject({
      styleId: 'builtin:pp.plain',
      options: { size: 36, decimals: 0, plate: true },
      rect: { x: 1736, y: 136 },
    });
    expect(plus.warnings.scenes).toEqual([]);
    expect(plus.theme.baseId).toBe('classic');

    const show = applyBuiltinLayoutPreset(showcase!, BUILTIN_STYLES);
    expect(show.layout.elements.find((element) => element.id === 'mapInfo')).toMatchObject({
      styleId: 'builtin:mapInfo.broadcast',
      options: { corners: true, player: true },
    });
    expect(show.layout.elements.find((element) => element.id === 'leaderboard')).toMatchObject({
      styleId: 'builtin:leaderboard.avatar',
      scenes: ['gameplay'],
    });
    expect(show.warnings.scenes).toEqual([]);
    expect(show.scenes.results.styleId).toBe('builtin:results.showcase');
    expect(show.scenes.playerCard.styleId).toBe('builtin:playerCard.compact');
    expect(show.theme).toEqual(DIRECTOR_THEME);

    // A set: the twelve information elements, each in the pack of its type, with the cards of its look.
    for (const tokens of SETS) {
      const shown = applyBuiltinLayoutPreset(preset(`builtin:${tokens.id}`), BUILTIN_STYLES);
      expect(
        shown.layout.elements
          .filter((element) => !['playfield', 'skip', 'countdown'].includes(element.id))
          .map((element) => element.styleId),
        tokens.id,
      ).toEqual(
        [
          'health',
          'playerInfo',
          'stars',
          'bpm',
          'score',
          'accuracy',
          'strainGraph',
          'leaderboard',
          'keys',
          'combo',
          'hitError',
          'pp',
        ].map((type) => `builtin:${type}.${tokens.id}`),
      );
      expect(shown.warnings.elements, tokens.id).toEqual([]);
      expect(shown.warnings.scenes, tokens.id).toEqual([]);
      // The set's cards are the cards of its own look, with their options at the defaults.
      for (const kind of ['playerCard', 'beatmapCard', 'results'] as const) {
        expect(shown.scenes[kind].styleId, `${tokens.id} ${kind}`).toBe(
          `builtin:${kind}.${tokens.id}`,
        );
      }
      expect(shown.theme, tokens.id).toEqual(tokens.theme);
    }

    // No HUD: the playfield (with the cursor) and the beatmap's countdown, nothing else.
    const bare = applyBuiltinLayoutPreset(noHud!, BUILTIN_STYLES);
    expect(bare.layout.elements.map((element) => element.id)).toEqual(['playfield', 'countdown']);
    expect(bare.warnings.scenes).toEqual([]);
    expect(bare.theme.baseId).toBe('classic');
  });

  it('draw nothing over their own scenes: every element shows in the gameplay only', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      for (const element of preset.layout.elements) {
        expect([preset.id, element.id, element.scenes]).toEqual([
          preset.id,
          element.id,
          ['gameplay'],
        ]);
      }
    }
  });

  it('are frozen all the way down', () => {
    const preset = BUILTIN_LAYOUT_PRESETS[0]!;
    expect(Object.isFrozen(preset.layout.elements[1]!.options)).toBe(true);
    expect(Object.isFrozen(preset.scenes.results)).toBe(true);
    expect(() => {
      (preset.layout.elements[0] as { locked: boolean }).locked = true;
    }).toThrow(TypeError);
  });

  it('share nothing with what applying them gives', () => {
    const preset = BUILTIN_LAYOUT_PRESETS[0]!;
    const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
    applied.layout.elements[0]!.locked = true;
    applied.theme.accent = '#000000';
    expect(preset.layout.elements[0]!.locked).toBe(false);
    expect(preset.theme.accent).toBe('#7cc4ff');
  });
});
