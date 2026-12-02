/**
 * What the thumbnail's style rows do: one step of the history for each change, and, for a
 * design whose style is not installed, the changes act on the style it is drawn in.
 */
import { describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME, newThumbnailDesign, thumbnailData } from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import { thumbnailStyleInput } from '../src/thumbnail/style-input.ts';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';

function host(styleId: string) {
  const design: ThumbnailDesign = { ...newThumbnailDesign(), styleId, options: {} };
  const commit = vi.fn();
  const scene: ThumbnailScene = {
    design,
    data: thumbnailData(
      { values: {}, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
      {},
    ),
    theme: CLASSIC_THEME,
    pictures: { background: null, avatar: null, assets: new Map() },
  };
  return {
    commit,
    input: thumbnailStyleInput({
      scene: () => scene,
      committed: () => design,
      commit,
      replayMods: () => [],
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
});
