/** Whether a card in a missing style draws a place and shows a board mark: its stand-in's, in the video's shape. */
import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  SAMPLE_SCENE_DATA,
  createStyleRegistry,
  validateStylePack,
} from '@ord/core';
import type { FrameShape, StyleDefinition } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { newTimeline } from './project-fixtures.ts';

const MARKS: Readonly<Record<string, Partial<StyleDefinition>>> = {
  'builtin:results.arc': { beatmapFields: [], needs: [] },
  'builtin:results.arc-pair': { beatmapFields: [], needs: [] },
  'builtin:results.arc-pair-vertical': { beatmapFields: ['playCount'], needs: ['board'] },
};
const STYLES = createStyleRegistry(
  BUILTIN_STYLES.styles.map((style) => ({ ...style, ...MARKS[style.id] })),
);

/** A made-up card pack whose one text is `text`. */
function packWith(text: string, sha: string): PackSource {
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 3,
      id: 'test:results.made-up',
      type: 'results',
      name: 'Made up',
      version: '1.0.0',
      author: 'tester',
      license: 'CC0-1.0',
      box: { width: 1920, height: 1080, resize: 'scale' },
      place: { x: 0, y: 0 },
      scene: { natural: 4000, settle: 1000 },
      root: [{ type: 'text', id: 'line', text, x: 0, y: 0, size: 20 }],
    },
    [],
  );
  if (!checked.ok) throw new Error('the made-up pack is not sound');
  return { sha256: sha.repeat(64), manifest: checked.pack.manifest };
}
const PACKS: Readonly<Record<string, PackSource>> = {
  'builtin:results.arc': packWith('A title', 'a'),
  'builtin:results.arc-pair': packWith('A title', 'b'),
  'builtin:results.arc-pair-vertical': packWith('{online.leaderboardRank.text}', 'c'),
};

vi.mock('../src/render/pack/installed-packs.ts', async (original) => {
  const real = await original<typeof import('../src/render/pack/installed-packs.ts')>();
  return {
    ...real,
    currentStyles: () => STYLES,
    packSourceOf: (id: string) => PACKS[id] ?? real.packSourceOf(id),
  };
});

const { cardPlaceJudge, drawsPlace } = await import('../src/scenes/card-places.ts');
const { boardBadgeText } = await import('../src/studio/timeline/board-badge.ts');

/** The results card of a new time line, in a style this version lacks, with `options`. */
function card(options: SceneClip['options']): SceneClip {
  const results = newTimeline()
    .video.flatMap((track) => track.clips)
    .find((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results');
  if (results === undefined) throw new Error('a new time line has a results card');
  return { ...results, styleId: 'example:results.gone', options };
}

const CASES = [
  ['horizontal', {}, false],
  ['horizontal', { 'left-play': 'first' }, false],
  ['vertical', {}, false],
  ['vertical', { 'left-play': 'first' }, true],
] as const;

describe('a card whose style is missing', () => {
  it.each(CASES)(
    'of a %s video with the options %j draws a place as its stand-in does',
    (shape: FrameShape, options, draws) => {
      const clip = card(options);
      expect(drawsPlace(clip, SAMPLE_SCENE_DATA, shape)).toBe(draws);
      expect(cardPlaceJudge(SAMPLE_SCENE_DATA)(clip, shape)).toBe(draws);
    },
  );

  it.each(CASES)(
    'of a %s video with the options %j has a board mark as its stand-in does',
    (shape: FrameShape, options, marked) => {
      const judge = cardPlaceJudge(SAMPLE_SCENE_DATA);
      expect(boardBadgeText(card(options), shape) !== null).toBe(marked);
      expect(boardBadgeText(card(options), shape, [], judge) !== null).toBe(marked);
    },
  );
});
