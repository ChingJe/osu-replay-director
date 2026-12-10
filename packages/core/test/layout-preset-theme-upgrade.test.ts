/**
 * What reading a layout preset that 0.2.x saved does to its theme. Format version 1 had a `theme`
 * part, drawn into every element, card and the thumbnail of the video it was applied to; version 2
 * keeps a theme on each saved element clip, each look of a card and the thumbnail, and has no
 * theme part. The sample is `fixtures/v0.2.2/layout-preset.json` (made-up data).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkLayoutPreset, readLayoutPresetJson, thumbnailWithSetValues } from '../src/index.ts';
import type { LayoutPreset } from '../src/index.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample file.
type Json = Record<string, any>;

const sample = (): Json =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./fixtures/v0.2.2/layout-preset.json', import.meta.url)),
      'utf-8',
    ),
  ) as Json;

function readOf(json: Json): { layoutPreset: LayoutPreset; upgraded: boolean } {
  const result = readLayoutPresetJson(JSON.stringify(json));
  if (!('layoutPreset' in result)) throw new Error(`not read: ${JSON.stringify(result)}`);
  return result;
}

/** Every theme of the parts that carry one now, but the thumbnail's (see `thumbThemeOf`). */
function themesOf(layoutPreset: LayoutPreset) {
  const { tracks, scenes } = layoutPreset.parts;
  return [
    ...(tracks === undefined ? [] : savedElementClips(tracks).map((clip) => clip.theme)),
    ...(scenes === undefined
      ? []
      : SCENE_KINDS.flatMap((kind) => scenes[kind].map((look) => look.theme))),
  ];
}

/**
 * The theme the thumbnail has after the upgrade: the theme the preset had, with what the
 * thumbnail's Arc style drew with written into it (`thumbnailWithSetValues`).
 */
function thumbThemeOf(layoutPreset: LayoutPreset) {
  return layoutPreset.parts.thumb?.theme;
}

/** `theme` as the Arc thumbnail of the samples has it after the upgrade. */
function arcThumbnailTheme(theme: unknown) {
  return thumbnailWithSetValues({
    styleId: 'builtin:thumbnail.arc',
    options: { accent: 'accent' },
    theme,
  }).theme;
}

describe('reading a layout preset of version 1', () => {
  it('writes its theme into each saved element clip, each look of a card and the thumbnail, and drops the part', () => {
    const json = sample();
    const own = json.parts.theme;
    expect(own.accent).toBe('#8e9aff');
    const { layoutPreset, upgraded } = readOf(json);
    expect(upgraded).toBe(true);
    const themes = themesOf(layoutPreset);
    expect(themes.length).toBeGreaterThan(10);
    for (const theme of themes) expect(theme).toEqual(own);
    expect(thumbThemeOf(layoutPreset)).toEqual(arcThumbnailTheme(own));
    expect(layoutPreset.parts).not.toHaveProperty('theme');
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    // Each has a copy.
    expect(new Set([...themes, thumbThemeOf(layoutPreset)]).size).toBe(themes.length + 1);
  });

  it('gives a preset that has no theme part the classic theme, which follows the accent when applied', () => {
    const json = sample();
    delete json.parts.theme;
    const { layoutPreset } = readOf(json);
    for (const theme of themesOf(layoutPreset)) expect(theme).toEqual(CLASSIC_THEME);
    expect(thumbThemeOf(layoutPreset)).toEqual(arcThumbnailTheme(CLASSIC_THEME));
  });

  it('keeps the theme of a preset that has only that part, to be pasted into the clips when it is applied', () => {
    const json = sample();
    json.parts = { theme: json.parts.theme };
    json.assets = [];
    json.stylePacks = [];
    const { layoutPreset } = readOf(json);
    expect(layoutPreset.parts).toEqual({ theme: json.parts.theme });
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
  });

  it('keeps the theme part of a preset that lacks one of the parts that carry a theme now', () => {
    const json = sample();
    delete json.parts.thumb;
    const { layoutPreset } = readOf(json);
    expect(layoutPreset.parts.theme).toEqual(json.parts.theme);
    // What it has is in its theme all the same.
    for (const theme of themesOf(layoutPreset)) expect(theme).toEqual(json.parts.theme);
  });

  it('does not change the text that was read', () => {
    const json = sample();
    const before = JSON.stringify(json);
    readOf(json);
    expect(JSON.stringify(json)).toBe(before);
  });
});
