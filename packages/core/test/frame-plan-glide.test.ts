// What an element over one play reads once the play has ended: the state stays, the time its
// numbers glide at goes on.
import { expect, it } from 'vitest';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import { onePlay } from '../src/edit/plays.ts';
import { element, facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';

/** The fixtures' play from 3 s of the video (beatmap 1 s) to its end at 61 s, pp over it and on. */
const made = timeline({
  video: [
    videoTrack('play', [gameplay('g', 3000, 1000, 61_000)]),
    videoTrack('hud', [element('pp', 'pp', 3000, 70_000, { replay: { inPoint: 1000 } })]),
  ],
});

function dataAt(time: number, rate = 1) {
  const plan = framePlanAt(
    {
      timeline: { ...made, clockRate: rate },
      facts: onePlay(facts({})),
      frameMs: 20,
      offline: new Map(),
      resolvedRects: new Map(),
    },
    time,
    time,
  );
  const layer = clipLayers(plan.layers).find((shown) => shown.clipId === 'pp')!;
  return layer.kind === 'element' ? layer.data : undefined;
}

it('goes on past the end of the play with the time its numbers glide at', () => {
  expect(dataAt(62_000)).toMatchObject({ time: 60_000 });
  expect(dataAt(62_000)).not.toHaveProperty('glideTime');
  expect(dataAt(63_000)).not.toHaveProperty('glideTime');
  expect(dataAt(65_000)).toMatchObject({ time: 61_000, glideTime: 63_000 });
});

it('goes on at the rate of the play', () => {
  // At 1.5 times the play ends 40 s into its clips, 43 s into the video.
  expect(dataAt(43_000, 1.5)).not.toHaveProperty('glideTime');
  expect(dataAt(45_000, 1.5)).toMatchObject({ time: 61_000, glideTime: 64_000 });
});
