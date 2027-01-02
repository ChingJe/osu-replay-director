/**
 * The board a card's view is made for is asked in the shape of the video it is drawn in. The board
 * of a card whose style is missing is its stored options in either shape, so the shape asked is checked.
 */
import { describe, expect, it, vi } from 'vitest';
import { SAMPLE_SCENE_DATA } from '@ord/core';
import type { FrameShape } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { newTimeline } from './project-fixtures.ts';

const asked = vi.hoisted(() => [] as unknown[]);

vi.mock('@ord/core', async (original) => {
  const real = await original<typeof import('@ord/core')>();
  return {
    ...real,
    boardQueryOf: (...args: Parameters<typeof real.boardQueryOf>) => {
      asked.push(args[1].shape);
      return real.boardQueryOf(...args);
    },
  };
});
vi.mock('../src/scenes/scene-pack-view.ts', () => ({
  createScenePackView: async (init: unknown) => ({ init }),
}));

const { viewOfCard } = await import('../src/scenes/card-source.ts');

function resultsCard(): SceneClip {
  const card = newTimeline()
    .video.flatMap((track) => track.clips)
    .find((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results');
  if (card === undefined) throw new Error('a new time line has a results card');
  return card;
}

describe('the view of a card', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'in a %s video asks for its board in that shape',
    async (shape: FrameShape) => {
      asked.length = 0;
      const { styleId, options, theme } = resultsCard();
      await viewOfCard(
        { data: SAMPLE_SCENE_DATA, dataFor: () => SAMPLE_SCENE_DATA, avatarUrl: null },
        { kind: 'results', choice: { styleId, options, theme }, own: {}, shape },
      );
      expect(asked).toEqual([shape, shape]);
    },
  );
});
