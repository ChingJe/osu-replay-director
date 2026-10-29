import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import { checkVideoLayout } from '../src/layout/check-layout.ts';
import { BUILTIN_PRESETS } from '../src/profile/builtin-presets.ts';
import { applyPreset } from '../src/profile/presets.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { checkSceneLooks } from '../src/scenes/check-template.ts';
import { BUILTIN_STYLES } from '../src/styles/builtin-styles.ts';
import { checkComponentTheme } from '../src/theme/theme.ts';

describe('the built-in presets', () => {
  it('are Stable+, Showcase and Minimal, with stored layouts that keep the playfield', () => {
    expect(BUILTIN_PRESETS.map((preset) => preset.id)).toEqual([
      'builtin:stable-plus',
      'builtin:showcase',
      'builtin:minimal',
    ]);
    for (const preset of BUILTIN_PRESETS) {
      expect(firstProblem(() => checkVideoLayout(preset.layout, 'layout', null))).toBeNull();
      expect(firstProblem(() => checkComponentTheme(preset.theme, 'theme'))).toBeNull();
      expect(Object.keys(preset.scenes).sort()).toEqual([...SCENE_KINDS].sort());
      const ids = preset.layout.elements.map((element) => element.id);
      expect(ids).toContain('playfield');
      expect(ids).toContain('skip');
    }
  });

  it('apply as resolved looks an export job accepts', () => {
    for (const preset of BUILTIN_PRESETS) {
      const applied = applyPreset(preset, BUILTIN_STYLES);
      expect(
        firstProblem(() => checkVideoLayout(applied.layout, 'layout', BUILTIN_STYLES)),
      ).toBeNull();
      expect(
        firstProblem(() => checkSceneLooks(applied.scenes, 'scenes', BUILTIN_STYLES)),
      ).toBeNull();
    }
  });

  it('show their styles that come later in the default style, and say so', () => {
    const [stablePlus, showcase, minimal] = BUILTIN_PRESETS;
    const plus = applyPreset(stablePlus!, BUILTIN_STYLES);
    // Everything but the pp counter's style exists today.
    expect(plus.warnings.elements.map((warning) => warning.elementId)).toEqual(['pp']);
    expect(plus.layout.elements.find((element) => element.id === 'pp')).toMatchObject({
      styleId: 'builtin:pp.classic',
      options: { showFc: true },
      rect: { x: 1736, y: 136 },
    });
    expect(plus.warnings.scenes).toEqual([]);

    const show = applyPreset(showcase!, BUILTIN_STYLES);
    // The map info bar has no style yet: it is left out until it has.
    const mapInfo = show.warnings.elements.find((warning) => warning.elementId === 'mapInfo');
    expect(mapInfo?.dropped).toBe(true);
    expect(show.layout.elements.some((element) => element.id === 'mapInfo')).toBe(false);
    expect(show.layout.elements.find((element) => element.id === 'leaderboard')).toMatchObject({
      styleId: 'builtin:leaderboard.classic',
      scenes: ['gameplay', 'results'],
    });
    expect(show.warnings.scenes).toEqual([
      {
        scene: 'results',
        style: {
          problem: 'unknown',
          styleId: 'builtin:results.showcase',
          type: 'results',
          fallback: 'builtin:results.classic',
        },
      },
    ]);
    expect(show.theme.accent).toBe('#8e9aff');

    const small = applyPreset(minimal!, BUILTIN_STYLES);
    expect(small.layout.elements.map((element) => element.id)).toEqual([
      'playfield',
      'skip',
      'countdown',
      'score',
      'accuracy',
      'combo',
      'pp',
    ]);
  });

  it('are frozen all the way down', () => {
    const preset = BUILTIN_PRESETS[0]!;
    expect(Object.isFrozen(preset.layout.elements[1]!.options)).toBe(true);
    expect(Object.isFrozen(preset.scenes.results)).toBe(true);
    expect(() => {
      (preset.layout.elements[0] as { locked: boolean }).locked = true;
    }).toThrow(TypeError);
  });

  it('share nothing with what applying them gives', () => {
    const preset = BUILTIN_PRESETS[0]!;
    const applied = applyPreset(preset, BUILTIN_STYLES);
    applied.layout.elements[0]!.locked = true;
    applied.theme.accent = '#000000';
    expect(preset.layout.elements[0]!.locked).toBe(false);
    expect(preset.theme.accent).toBe('#7cc4ff');
  });
});
