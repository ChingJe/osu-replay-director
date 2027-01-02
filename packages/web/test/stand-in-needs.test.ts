/** What a card in a missing style needs of the website: its stand-in's, in the video's shape. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, createStyleRegistry } from '@ord/core';
import type { FrameShape, StyleDefinition } from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import { beatmapNeeds, drawsBoard, videoNeeds } from '../src/project/website-needs.ts';
import { newTimeline } from './project-fixtures.ts';

const MARKS: Readonly<Record<string, Partial<StyleDefinition>>> = {
  'builtin:results.arc': { beatmapFields: [], needs: [] },
  'builtin:results.arc-pair': { beatmapFields: [], needs: [] },
  'builtin:results.arc-pair-vertical': { beatmapFields: ['playCount'], needs: ['board'] },
};
const STYLES = createStyleRegistry(
  BUILTIN_STYLES.styles.map((style) => ({ ...style, ...MARKS[style.id] })),
);

/** A new time line of `shape` with its results card alone, in a style this version lacks. */
function video(shape: FrameShape, options: SceneClip['options']): EditTimeline {
  const timeline = structuredClone(newTimeline());
  for (const track of timeline.video) {
    track.clips = track.clips.filter((clip) => clip.kind === 'scene' && clip.scene === 'results');
  }
  for (const clip of styledClipsOf(timeline)) {
    Object.assign(clip, { styleId: 'example:results.gone', options });
  }
  return shape === 'vertical' ? { ...timeline, shape } : timeline;
}
const cardsOf = (timeline: EditTimeline) =>
  styledClipsOf(timeline).filter((clip): clip is SceneClip => clip.kind === 'scene');

describe('a card whose style is missing', () => {
  it.each([
    ['horizontal', {}, false],
    ['horizontal', { 'left-play': 'first' }, false],
    ['vertical', {}, false],
    ['vertical', { 'left-play': 'first' }, true],
  ] as const)(
    'of a %s video with the options %j needs the board and beatmap of its stand-in',
    (shape, options, needs) => {
      const timeline = video(shape, options);
      const [card] = cardsOf(timeline);
      expect(card).toBeDefined();
      const needed = videoNeeds(STYLES, timeline, { page: 'https://osu.ppy.sh/b/1' });
      expect(needed.beatmap).toBe(needs);
      expect(needed.boards.length > 0).toBe(needs);
      expect(beatmapNeeds(STYLES, [card!], shape).beatmap).toBe(needs);
      expect(drawsBoard(STYLES, card!, shape)).toBe(needs);
    },
  );
});
