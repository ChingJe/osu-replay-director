/**
 * What the thumbnail's style rows do: one step of the history for each change, and, for a
 * design whose style is not installed, the changes act on the style it is drawn in.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_THEMES,
  newThumbnailDesign,
  themeItemOf,
  thumbnailData,
  withThemeItem,
} from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import { thumbnailStyleInput } from '../src/thumbnail/style-input.ts';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';

function host(
  styleId: string,
  theme = newThumbnailDesign().theme,
  options: ThumbnailDesign['options'] = {},
) {
  const design: ThumbnailDesign = { ...newThumbnailDesign(), styleId, options, theme };
  const commit = vi.fn();
  const scene: ThumbnailScene = {
    design,
    data: thumbnailData(
      { values: {}, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
      {},
    ),
    pictures: { background: null, avatar: null, assets: new Map() },
  };
  return {
    commit,
    input: thumbnailStyleInput({
      scene: () => scene,
      committed: () => design,
      commit,
      preview: () => undefined,
      finish: () => undefined,
      cancel: () => undefined,
      replayMods: () => [],
      picture: () => null,
    }),
  };
}

describe('the thumbnail style rows', () => {
  it('offer the built-in styles and commit a change of option on the style in use', () => {
    const { input, commit } = host('builtin:thumbnail.arc');
    expect(input.styles.map((style) => style.id)).toContain('builtin:thumbnail.arc');
    input.onOption('accent', '#336699');
    const [design, label] = commit.mock.calls[0]!;
    expect(label).toBe('Option of Thumbnail');
    expect(design).toMatchObject({
      styleId: 'builtin:thumbnail.arc',
      options: { accent: '#336699' },
    });
  });

  it('keep what the design holds for other versions of its style, except for the option set', () => {
    const kept = { accent: '#112233', zKeptGlow: true, zKeptAccent: '#445566' };
    const { input, commit } = host('builtin:thumbnail.arc', undefined, kept);
    input.onOption('accent', '#336699');
    const [design] = commit.mock.calls[0]! as [ThumbnailDesign];
    expect(design.options).toMatchObject({ accent: '#336699', zKeptGlow: true });
    expect(design.options).not.toHaveProperty('zKeptAccent');
  });

  it('put the options of a style back to their defaults', () => {
    const { input, commit } = host('builtin:thumbnail.arc');
    input.onReset();
    expect(commit.mock.calls[0]![1]).toBe('Reset options of Thumbnail');
    expect(commit.mock.calls[0]![0]).toMatchObject({ options: { accent: 'accent' } });
  });

  it('act on the default style when the design’s style is not installed', () => {
    const { input, commit } = host('example:thumbnail.gone');
    input.onOption('accent', '#336699');
    expect(commit.mock.calls[0]![0]).toMatchObject({
      styleId: 'builtin:thumbnail.arc',
      options: { accent: '#336699' },
    });
  });

  it('give the Theme section the thumbnail’s own theme and what its style draws from', () => {
    const { input } = host('builtin:thumbnail.arc');
    expect(input.themeSection.themes).toHaveLength(1);
    // The built-in thumbnails read the theme's accent (through the Accent option), text,
    // surface and three fonts; Block, Hairline and Arcade read the muted colour too.
    const shared = ['accent', 'text', 'surface', 'fonts.display', 'fonts.numbers', 'fonts.body'];
    expect([...input.themeSection.used].sort()).toEqual([...shared].sort());
    expect(input.themeSection.used.has('card.radius')).toBe(false);
    for (const [name, muted] of [
      ['arc', false],
      ['block', true],
      ['hairline', true],
      ['arcade', true],
      ['riso', false],
    ] as const) {
      const used = host(`builtin:thumbnail.${name}`).input.themeSection.used;
      expect(
        [...shared].every((item) => used.has(item as never)),
        name,
      ).toBe(true);
      expect(used.has('muted'), name).toBe(muted);
    }
  });

  it('commit a change of the theme as one step named after the row and the thumbnail', () => {
    const { input, commit } = host('builtin:thumbnail.arc');
    input.themeSection.edits.set(themeItemOf('text')!, '#123456');
    expect(commit.mock.calls[0]![1]).toBe('Theme text of Thumbnail');
    expect(commit.mock.calls[0]![0].theme.colours.text).toBe('#123456');
    input.themeSection.edits.setBase('block');
    expect(commit.mock.calls[1]![1]).toBe('Theme of Thumbnail');
    expect(commit.mock.calls[1]![0].theme).toEqual(BUILTIN_THEMES.block);
  });

  it('put an item, the judgement colours or the whole theme back, and nothing for a theme that is not built in', () => {
    const edited = withThemeItem(
      withThemeItem(BUILTIN_THEMES.arc, 'accent', '#ff00ff'),
      'judgement.miss',
      '#000001',
    );
    const { input, commit } = host('builtin:thumbnail.arc', edited);
    input.themeSection.edits.reset('accent');
    expect(commit.mock.calls[0]![1]).toBe('Reset Theme accent of Thumbnail');
    expect(commit.mock.calls[0]![0].theme.accent).toBe(BUILTIN_THEMES.arc.accent);
    expect(commit.mock.calls[0]![0].theme.colours.judgement.miss).toBe('#000001');
    input.themeSection.edits.reset('judgements');
    expect(commit.mock.calls[1]![1]).toBe('Reset Judgements of Thumbnail');
    expect(commit.mock.calls[1]![0].theme.colours.judgement).toEqual(
      BUILTIN_THEMES.arc.colours.judgement,
    );
    input.themeSection.edits.reset(null);
    expect(commit.mock.calls[2]![1]).toBe('Reset theme of Thumbnail');
    expect(commit.mock.calls[2]![0].theme).toEqual(BUILTIN_THEMES.arc);
    const own = host('builtin:thumbnail.arc', { ...BUILTIN_THEMES.arc, baseId: 'mine' });
    own.input.themeSection.edits.reset(null);
    expect(own.commit).not.toHaveBeenCalled();
  });
});
