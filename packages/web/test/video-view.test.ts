// Which frames a view of a video has decoded, with a decoder of its own and with one it shares.
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import type { DecoderLane } from '../src/render/media/decoder-lane.ts';
import { VideoView } from '../src/render/media/video-view.ts';
import type { ViewedVideo } from '../src/render/media/video-view.ts';

/** A view whose turn on the decoder comes when the test says so; the frames it had decoded. */
function openView({
  takesTurns,
  prefetches = false,
}: {
  takesTurns: boolean;
  prefetches?: boolean;
}) {
  const frames = new Map<number, Texture>();
  const decoded: number[] = [];
  let begin: () => void = () => {};
  const lane = { isWhereLeft: () => true } as unknown as DecoderLane;
  const video: ViewedVideo = {
    frames,
    lastFrame: 999,
    ready: true,
    ahead: 8,
    reserve: 4,
    keepsRuns: true,
    catchUpRange: 100,
    prefetches,
    takesTurns: () => takesTurns,
    touch: () => {},
    keyFrameBefore: async () => 0,
    turn: async (_view, job) => {
      await new Promise<void>((resolve) => (begin = resolve));
      return job(lane);
    },
    decodeOn: async (_lane, _view, index) => void decoded.push(index),
    changed: () => {},
  };
  return { view: new VideoView(video), frames, decoded, begin: () => begin() };
}

describe('a view of a video', () => {
  it.each([
    ['its clock is at by then, when others use the decoder too', true, 112],
    ['it asked for, when the decoder is its own', false, 100],
  ])('decodes in its turn the frame %s', async (_, takesTurns, expected) => {
    const { view, decoded, begin } = openView({ takesTurns });
    for (const index of [100, 104, 112]) view.textureAt(index);
    begin();
    await nextTurn();
    expect(decoded).toEqual([expected]);
  });

  it.each([
    ['leaves out those decoded for others on the decoder it shares', true, []],
    [
      'has them decoded all the same with a decoder of its own, which would fall behind',
      false,
      [100],
    ],
  ])('asked for the frames ahead, %s', async (_, takesTurns, expected) => {
    const { view, frames, decoded, begin } = openView({ takesTurns, prefetches: true });
    for (let index = 100; index < 106; index++) frames.set(index, Texture.EMPTY);
    view.textureAt(100);
    begin();
    await nextTurn();
    expect(decoded).toEqual(expected);
  });
});
