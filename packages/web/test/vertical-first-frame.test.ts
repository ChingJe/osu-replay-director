/** What a vertical version shows before the plate of its card is over the elements. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import { clipLayers, framePlanAt, onePlay } from '@ord/core/edit';
import type { ClipLayer, EditTimeline, SceneClip } from '@ord/core/edit';
import { CARD_MANIFESTS } from '../../core/src/style-packs/builtin/cards/index.ts';
import { scenePlayData } from '../../core/src/style-packs/run/scene-play.ts';
import { sceneClock, sceneTimingOf } from '../../core/src/style-packs/scene-timing.ts';
import { frameOf } from '../../core/test/style-pack-run-fixtures.ts';
import {
  FRAME,
  PASSED,
  cardsOf,
  edited,
  horizontal,
  vertical,
} from './vertical-opening-fixtures.ts';

const NAMES = BUILTIN_LAYOUT_PRESETS.filter(
  (preset) => shapeOfLayoutPreset(preset) === 'vertical',
).map(({ name }) => name);

function layersAt(timeline: EditTimeline, time: number): ClipLayer[] {
  const input = {
    timeline,
    facts: onePlay(PASSED),
    frameMs: FRAME,
    offline: new Map(),
    resolvedRects: new Map(),
  };
  return clipLayers(framePlanAt(input, time, time).layers);
}

/** How much of what is under it the plate of `card` hides at `time` ms into it, 0 to 1. */
function plateAt(card: SceneClip, time: number): number {
  const pack = CARD_MANIFESTS.find(({ id }) => id === card.styleId)!;
  const timing = sceneTimingOf({ ...pack, scene: pack.scene! });
  const clock = sceneClock(timing, time, card.duration);
  const [root] = frameOf(pack, {
    time: clock.time,
    play: scenePlayData(clock),
    values: { 'scene.time': clock.time, 'scene.length': clock.length },
  });
  if (root?.type !== 'group') throw new Error('no card');
  return root.children.find(({ id }) => id === 'plate')!.opacity;
}

const transitionsOf = (timeline: EditTimeline) =>
  timeline.video.flatMap(({ transitions }) =>
    transitions
      .filter(({ at }) => at.edge === 'start')
      .map(({ at, durationMs }) => [at, durationMs]),
  );

function expectNoFlash(timeline: EditTimeline): void {
  const [card] = cardsOf(timeline, 'beatmapCard');
  const first = layersAt(timeline, 0);
  const opacities = (kind: ClipLayer['kind']) =>
    first.filter((layer) => layer.kind === kind).map(({ placement }) => placement.opacity);
  expect(opacities('play')).toEqual([1]);
  expect(opacities('background')).toEqual([1]);
  expect(opacities('element').filter((opacity) => opacity > 0)).toEqual([]);
  let frames = 0;
  for (let plate = 0; plate < 0.9; frames++) {
    const time = frames * FRAME;
    plate = plateAt(card!, time);
    for (const { kind, clipId, placement } of layersAt(timeline, time)) {
      if (kind !== 'element') continue;
      const shows = placement.opacity * (1 - plate);
      expect(shows, `${clipId} at frame ${frames}`).toBeLessThan(0.1);
      if (plate < 0.9) expect(placement.opacity, clipId).toBeLessThanOrEqual(0.25);
    }
  }
  expect(frames).toBeGreaterThan(3);
  const later = layersAt(timeline, 1000).filter(({ kind }) => kind === 'element');
  expect(later.length).toBeGreaterThan(5);
  expect(later.every(({ placement }) => placement.opacity === 1)).toBe(true);
}

describe.each(NAMES)('the first frames of a version made with %s', (name) => {
  it('show the play whole and no element, wherever the video is started', async () => {
    const made = await vertical(horizontal(PASSED), PASSED, name);
    expectNoFlash(made.timeline);
    const { timeline } = edited(made, PASSED, { op: 'startVideoAt', at: 5000 });
    expectNoFlash(timeline);
    expect(transitionsOf(timeline)).toEqual(transitionsOf(made.timeline));
  });
});

it('do not get back a way in that the user took away', async () => {
  const made = structuredClone(await vertical(horizontal(PASSED), PASSED));
  for (const track of made.timeline.video) track.transitions = [];
  const { timeline } = edited(made, PASSED, { op: 'startVideoAt', at: 5000 });
  expect(transitionsOf(timeline)).toEqual([]);
});
