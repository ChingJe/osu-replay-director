import { describe, expect, it } from 'vitest';
import { REFERENCE_FRAMES } from '@ord/core';
import type { StylePlace } from '@ord/core';
import { swapTimelineStyles } from '@ord/core/edit';
import { frameOfTimeline, shapeOf, storedShapeOf } from '../src/edit/frame-shape.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { element, FACTS, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX, ok } from './edit-ops-fixtures.ts';

const problem = (value: unknown) => editTimelineProblem(value, { looks: 'stored', assets: [] });

describe('the shape of a time line', () => {
  it('is horizontal when it says nothing, and vertical when it says so', () => {
    expect(problem(timeline())).toBeNull();
    expect(shapeOf(timeline())).toBe('horizontal');
    expect(frameOfTimeline(timeline())).toBe(REFERENCE_FRAMES.horizontal);
    const vertical = timeline({ shape: 'vertical' });
    expect(problem(vertical)).toBeNull();
    expect(shapeOf(vertical)).toBe('vertical');
    expect(frameOfTimeline(vertical)).toBe(REFERENCE_FRAMES.vertical);
  });

  it.each(['horizontal', 'square', '', null, undefined, 1, true, ['vertical']])(
    'refuses %j and names the field',
    (shape) => {
      expect(problem({ ...timeline(), shape })).toMatch(/^timeline\.shape /);
    },
  );

  it('is read from a stored time line that is not usable otherwise', () => {
    expect(storedShapeOf({ shape: 'vertical', video: 3 })).toBe('vertical');
    for (const value of [null, undefined, 'vertical', 5, {}, { shape: 'square' }])
      expect(storedShapeOf(value)).toBe('horizontal');
  });

  it('is written by a new time line only when it is vertical', () => {
    const input = {
      cards: builtinSceneChoices(),
      rules: LONG_INTRO_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    };
    const horizontal = JSON.stringify(buildEditTimeline(input));
    expect(horizontal).not.toContain('"shape"');
    expect(JSON.stringify(buildEditTimeline({ ...input, shape: 'horizontal' }))).toBe(horizontal);
    const vertical = buildEditTimeline({ ...input, shape: 'vertical' });
    expect(problem(vertical)).toBeNull();
    const { shape, ...rest } = vertical;
    expect(shape).toBe('vertical');
    // Its results card says so where it shows the result before the play is over.
    for (const { clips } of rest.video)
      for (const clip of clips) if (clip.kind === 'scene') delete clip.finalTag;
    expect(JSON.stringify(rest)).toBe(horizontal);
  });
});

describe('edits of a vertical time line', () => {
  // In the last third of the vertical frame's width and the middle third of its height; in the
  // horizontal frame it is in the middle and the last third.
  const rect = { x: 800, y: 900, width: 200, height: 100 };
  const withBox = (shape?: 'vertical') => {
    const clip = element('a', 'combo', 0, 1000, { styleId: 'builtin:combo.arc' });
    clip.transform.rect = { ...rect };
    return timeline({ video: [videoTrack('t', [clip])], ...(shape ? { shape } : {}) });
  };
  const rectOf = (value: ReturnType<typeof timeline>) =>
    (clipOf(value, 'a') as ElementClip).transform.rect;

  it('keep the side of a resized box by the thirds of its own frame', () => {
    const context = { ...CTX, boxOnStyleChange: () => ({ width: 100, height: 40 }) };
    const edit: TimelineEdit = {
      op: 'setLook',
      clips: ['a'],
      styleId: 'builtin:combo.hairline',
    };
    const vertical = ok(withBox('vertical'), edit, context).timeline;
    expect(vertical.shape).toBe('vertical');
    expect(rectOf(vertical)).toEqual({ x: 900, y: 930, width: 100, height: 40 });
    expect(rectOf(ok(withBox(), edit, context).timeline)).toEqual({
      x: 850,
      y: 960,
      width: 100,
      height: 40,
    });
  });

  it('do so when the version of a style is changed', () => {
    const places: Record<string, StylePlace> = {
      'builtin:combo.arc': { placement: 'box', defaultBox: { width: 200, height: 100 } },
      'builtin:combo.hairline': { placement: 'box', defaultBox: { width: 100, height: 40 } },
    };
    const context = { styles: CTX.styles, placeOf: (id: string) => places[id] };
    const swap = (shape?: 'vertical') =>
      rectOf(swapTimelineStyles(withBox(shape), () => 'builtin:combo.hairline', context));
    expect(swap('vertical')).toEqual({ x: 900, y: 930, width: 100, height: 40 });
    expect(swap()).toEqual({ x: 850, y: 960, width: 100, height: 40 });
  });

  it('scale a card from its place in the vertical frame', () => {
    const line = timeline({ shape: 'vertical', video: [videoTrack('t', [scene('c', 0, 3000)])] });
    const result = ok(line, {
      op: 'monitorDrag',
      clips: ['c'],
      at: 1000,
      drag: { kind: 'scale', factor: 0.5, anchor: [0, 0] },
    });
    // The middle goes from (540, 960) to half of that.
    expect(clipOf(result.timeline, 'c')).toMatchObject({
      transform: { position: { value: [-270, -480] }, scale: { value: 0.5 } },
    });
  });
});
