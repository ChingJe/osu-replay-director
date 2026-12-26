// The built-in themes: found by id, and their values frozen. "Edited", "back to the built-in
// value" and a style switch compare a clip's theme with these values, so a value that changes
// after release makes every stored clip look edited; a new look is a new id.
import { describe, expect, it } from 'vitest';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import {
  BUILTIN_THEMES,
  BUILTIN_THEME_IDS,
  BUILTIN_THEME_NAMES,
  isBuiltinThemeId,
} from '../src/index.ts';
import type { BuiltinThemeId } from '../src/index.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const MOTION = { enterMs: 450, stagger: 1, easing: 'out-cubic' };
const SET_JUDGEMENT = { great: '#62b8ff', ok: '#7fdc8a', meh: '#e8c23a', miss: '#ff6b6b' };

/** The six themes as the first release wrote them, spelled out in full. */
const RELEASED = {
  classic: {
    baseId: 'classic',
    accent: '#7cc4ff',
    colours: {
      text: '#f3f5f9',
      muted: '#a9b1c2',
      surface: '#14171f',
      surfaceAlpha: 0.62,
      border: '#ffffff',
      borderAlpha: 0.1,
      judgement: { great: '#62b8ff', ok: '#7fdc8a', meh: '#efc659', miss: '#ff6b78' },
    },
    fonts: { display: 'outfit', body: 'inter', numbers: 'inter' },
    plate: 'solid',
    card: { radius: 32, plate: 'solid', shadow: 0.35 },
    text: { shadow: 0.35, letterSpacing: 0, uppercaseLabels: false },
    motion: MOTION,
  },
  director: {
    baseId: 'director',
    accent: '#8e9aff',
    colours: {
      text: '#ededf0',
      muted: '#93939d',
      surface: '#141416',
      surfaceAlpha: 0.86,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: { great: '#62b8ff', ok: '#7fdc8a', meh: '#efc659', miss: '#ff6b78' },
    },
    fonts: {
      display: 'saira-semi-condensed',
      body: 'saira-semi-condensed',
      numbers: 'saira-semi-condensed',
    },
    plate: 'solid',
    card: { radius: 4, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.08, uppercaseLabels: true },
    motion: MOTION,
  },
  arc: {
    baseId: 'arc',
    accent: '#4aa3df',
    colours: {
      text: '#f0f0f0',
      muted: '#9aa0a6',
      surface: '#16181b',
      surfaceAlpha: 0.92,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'nunito', body: 'nunito', numbers: 'nunito' },
    plate: 'solid',
    card: { radius: 4, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.06, uppercaseLabels: false },
    motion: MOTION,
  },
  block: {
    baseId: 'block',
    accent: '#ffd200',
    colours: {
      text: '#f4f4f0',
      muted: '#8d8d93',
      surface: '#0b0b0c',
      surfaceAlpha: 1,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: {
      display: 'saira-semi-condensed',
      body: 'saira-semi-condensed',
      numbers: 'saira-semi-condensed',
    },
    plate: 'solid',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.12, uppercaseLabels: true },
    motion: MOTION,
  },
  hairline: {
    baseId: 'hairline',
    accent: '#ff4f1f',
    colours: {
      text: '#f2efe8',
      muted: '#a8a59f',
      surface: '#000000',
      surfaceAlpha: 0,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'newsreader', body: 'outfit', numbers: 'outfit' },
    plate: 'none',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.2, uppercaseLabels: true },
    motion: MOTION,
  },
  arcade: {
    baseId: 'arcade',
    accent: '#c6f432',
    colours: {
      text: '#ffffff',
      muted: '#cfcfcf',
      surface: '#111111',
      surfaceAlpha: 1,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'nunito', body: 'nunito', numbers: 'nunito' },
    plate: 'solid',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.04, uppercaseLabels: false },
    motion: MOTION,
  },
} as const;

/** The themes of the looks added since, spelled out in full. */
const ADDED = {
  'riso-2': {
    baseId: 'riso-2',
    accent: '#ff3d8b',
    colours: {
      text: '#15181d',
      muted: '#4a525c',
      surface: '#e0e4e8',
      surfaceAlpha: 1,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'nunito', body: 'outfit', numbers: 'nunito' },
    plate: 'solid',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.14, uppercaseLabels: true },
    motion: MOTION,
  },
  riso: {
    baseId: 'riso',
    accent: '#ff3d8b',
    colours: {
      text: '#1d1b18',
      muted: '#6f685e',
      surface: '#eee5d3',
      surfaceAlpha: 1,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'nunito', body: 'outfit', numbers: 'nunito' },
    plate: 'solid',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.14, uppercaseLabels: true },
    motion: MOTION,
  },
  visor: {
    baseId: 'visor',
    accent: '#3ee8c4',
    colours: {
      text: '#e6fff8',
      muted: '#8fb9b0',
      surface: '#03120f',
      surfaceAlpha: 0,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'jetbrains-mono', body: 'jetbrains-mono', numbers: 'jetbrains-mono' },
    plate: 'none',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.16, uppercaseLabels: true },
    motion: MOTION,
  },
  facet: {
    baseId: 'facet',
    accent: '#a47dff',
    colours: {
      text: '#f3efff',
      muted: '#a49dbb',
      surface: '#15111f',
      surfaceAlpha: 1,
      border: '#2f2f35',
      borderAlpha: 1,
      judgement: SET_JUDGEMENT,
    },
    fonts: { display: 'outfit', body: 'outfit', numbers: 'outfit' },
    plate: 'solid',
    card: { radius: 0, plate: 'solid', shadow: 0 },
    text: { shadow: 0, letterSpacing: 0.1, uppercaseLabels: true },
    motion: MOTION,
  },
} as const;

const ALL = { ...RELEASED, ...ADDED };

describe('the built-in themes', () => {
  it('are the six that came with the first release and the looks added since, each by its id, with exactly these values', () => {
    expect([...BUILTIN_THEME_IDS]).toEqual(Object.keys(ALL));
    for (const id of BUILTIN_THEME_IDS as readonly BuiltinThemeId[]) {
      expect(JSON.parse(JSON.stringify(BUILTIN_THEMES[id])), id).toEqual(ALL[id]);
    }
  });

  it('are the constants the sets of styles use, so each value is written once', () => {
    expect(BUILTIN_THEMES.classic).toBe(CLASSIC_THEME);
    expect(BUILTIN_THEMES.director).toBe(DIRECTOR_THEME);
    for (const set of SETS) expect(BUILTIN_THEMES[themeIdOfLook(set.id)]).toBe(set.theme);
  });

  it('have a name each for a list, and an id is told from another text', () => {
    expect(BUILTIN_THEME_NAMES).toEqual({
      classic: 'Classic',
      director: 'Showcase',
      arc: 'Arc',
      block: 'Block',
      hairline: 'Hairline',
      arcade: 'Arcade',
      'riso-2': 'Riso',
      riso: 'Riso cream',
      visor: 'Visor',
      facet: 'Facet',
    });
    expect(isBuiltinThemeId('arc')).toBe(true);
    expect(isBuiltinThemeId('toString')).toBe(false);
    expect(isBuiltinThemeId('Arc')).toBe(false);
    expect(isBuiltinThemeId('other')).toBe(false);
  });
});
