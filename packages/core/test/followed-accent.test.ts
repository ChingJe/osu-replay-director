// The classic theme follows the accent of the export settings: a layout preset's classic themes
// (the default classic theme, or the classic theme in that accent) are written in the accent, and
// every theme of any other kind stays.
import { describe, expect, it } from 'vitest';
import {
  applyBuiltinLayoutPreset,
  BUILTIN_STYLES,
  thumbnailWithSetValues,
  withFollowedAccent,
} from '../src/index.ts';
import type { LayoutPresetParts } from '../src/index.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { CLASSIC_THEME, DIRECTOR_THEME, classicThemeWithAccent } from '../src/theme/theme.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { newThumbnailDesign } from '../src/edit/thumbnail-edit.ts';
import { LEGACY_THUMBNAIL_LOOKS } from '../src/thumbnail/set-values.ts';

const PINK = '#ff5fa2';

/** The parts of the built-in preset `name`, with a thumbnail in the classic theme as it is stored. */
function partsOf(name: string): LayoutPresetParts {
  const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.name === name)!;
  const applied = applyBuiltinLayoutPreset(preset, BUILTIN_STYLES);
  return {
    tracks: applied.tracks,
    scenes: applied.scenes,
    thumb: newThumbnailDesign(CLASSIC_THEME),
  };
}

/** Every theme of the parts. */
function themesOf(parts: LayoutPresetParts) {
  return [
    ...savedElementClips(parts.tracks!).map((clip) => clip.theme),
    ...SCENE_KINDS.flatMap((kind) => parts.scenes![kind].map((look) => look.theme)),
    parts.thumb!.theme,
  ];
}

describe('withFollowedAccent', () => {
  it('writes the accent into every classic theme: saved element clips, looks of cards, the thumbnail', () => {
    const themes = themesOf(withFollowedAccent(partsOf('Stable+'), PINK));
    expect(themes.length).toBeGreaterThan(10);
    for (const theme of themes) expect(theme).toEqual(classicThemeWithAccent(PINK));
  });

  it('takes the classic theme in the accent of the settings too, as a video made at that accent has it, and no other accent', () => {
    const parts = withFollowedAccent(partsOf('Stable+'), PINK);
    for (const theme of themesOf(withFollowedAccent(parts, PINK))) {
      expect(theme).toEqual(classicThemeWithAccent(PINK));
    }
    // A classic theme in a colour that is not the settings' is a colour somebody chose.
    for (const theme of themesOf(withFollowedAccent(parts, '#00ff00'))) {
      expect(theme).toEqual(classicThemeWithAccent(PINK));
    }
  });

  it('leaves a theme that is not the classic one, and a classic one in another accent, as it is', () => {
    const parts = partsOf('Showcase');
    parts.thumb!.theme = DIRECTOR_THEME;
    const same = withFollowedAccent(parts, PINK);
    for (const theme of themesOf(same)) expect(theme).toEqual(DIRECTOR_THEME);
    const custom = partsOf('Stable+');
    custom.thumb!.theme = classicThemeWithAccent('#12ab34');
    const next = withFollowedAccent(custom, PINK);
    expect(next.thumb!.theme.accent).toBe('#12ab34');
    expect(next.scenes!.results[0]!.theme.accent).toBe(PINK);
  });

  it('does not change the parts given, and leaves the parts it has none of', () => {
    const parts = partsOf('Stable+');
    const before = JSON.stringify(parts);
    withFollowedAccent(parts, PINK);
    expect(JSON.stringify(parts)).toBe(before);
    expect(withFollowedAccent({}, PINK)).toEqual({});
    expect(themesOf(parts)[0]).toEqual(CLASSIC_THEME);
  });

  it('writes the accent into the legacy theme part of an older layout preset', () => {
    const parts = { theme: CLASSIC_THEME };
    expect(withFollowedAccent(parts, PINK).theme).toEqual(classicThemeWithAccent(PINK));
    expect(withFollowedAccent({ theme: DIRECTOR_THEME }, PINK).theme).toEqual(DIRECTOR_THEME);
  });
});

describe('withFollowedAccent and the thumbnails of the sets of styles', () => {
  /** The thumbnail of `style` with the classic theme in `accent` as an older file has it. */
  const thumbnailOf = (style: string, accent: string) =>
    thumbnailWithSetValues({
      ...newThumbnailDesign(classicThemeWithAccent(accent)),
      styleId: `builtin:thumbnail.${style}`,
    });

  for (const style of LEGACY_THUMBNAIL_LOOKS) {
    it(`follows the accent of the settings in the ${style} thumbnail that has what its style drew with written in`, () => {
      for (const written of [CLASSIC_THEME.accent, PINK]) {
        const parts = { thumb: thumbnailOf(style, written) };
        const next = withFollowedAccent(parts, PINK).thumb!;
        expect(next.theme).toEqual(thumbnailOf(style, PINK).theme);
        // It is still that: what the style drew with, and the accent of the settings.
        expect(next.theme.accent).toBe(PINK);
        expect(next.theme.baseId).toBe('classic');
        expect(next.theme.colours.text).not.toBe(CLASSIC_THEME.colours.text);
      }
    });

    it(`leaves the ${style} thumbnail in an accent that is neither the settings' nor the default`, () => {
      const parts = { thumb: thumbnailOf(style, '#12ab34') };
      expect(withFollowedAccent(parts, PINK).thumb).toBe(parts.thumb);
    });
  }

  it('leaves the thumbnail of a style that is not one of the sets in its classic theme as before', () => {
    const parts = {
      thumb: { ...newThumbnailDesign(CLASSIC_THEME), styleId: 'example:thumbnail.x' },
    };
    expect(withFollowedAccent(parts, PINK).thumb!.theme).toEqual(classicThemeWithAccent(PINK));
  });
});
