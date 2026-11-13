import { describe, expect, it } from 'vitest';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import { ease, fadeBlack } from '../src/edit/plan/window-math.ts';
import {
  background,
  element,
  gameplay,
  scene,
  timeline,
  transition,
  videoGroup,
  videoTrack,
} from './edit-fixtures.ts';
import { FRAME, input, kinds, layersAt, ofKind } from './edit-plan-fixtures.ts';

/** Two touching playfield clips a [0, 10 s) and b [10 s, 20 s) of one replay, cut in the middle. */
function joined(
  kind: 'crossDissolve' | 'dipToBlack',
  align: 'end' | 'center' | 'start',
  durationMs = 1000,
) {
  const track = videoTrack(
    't',
    [gameplay('a', 0, 10_000, 20_000), gameplay('b', 10_000, 30_000, 40_000)],
    {
      transitions: [
        transition('x', kind, durationMs, { edge: 'join', left: 'a', right: 'b', align }),
      ],
    },
  );
  return input(timeline({ video: [track], playExtent: { start: 0, end: 100_000 } }));
}

describe('transitions in the frame plan', () => {
  it('draws a track as before outside its transition windows', () => {
    const plan = joined('crossDissolve', 'center');
    expect(kinds(layersAt(plan, 9400))).toEqual(['play']);
    expect(kinds(layersAt(plan, 10_500))).toEqual(['play']);
    expect(ofKind(layersAt(plan, 9400), 'play')[0]!.clipId).toBe('a');
    expect(ofKind(layersAt(plan, 10_500), 'play')[0]!.clipId).toBe('b');
  });

  it('mixes the two clips of a cross dissolve on a join, each read at its own time', () => {
    const plan = joined('crossDissolve', 'center');
    // A quarter into the window [9500, 10500).
    const layer = layersAt(plan, 9750)[0]!;
    expect(layer.kind).toBe('dissolve');
    if (layer.kind !== 'dissolve') return;
    expect(layer.amount).toBeCloseTo(ease(0.25));
    expect(layer.from.kind === 'play' && layer.from.clipId).toBe('a');
    expect(layer.to.kind === 'play' && layer.to.clipId).toBe('b');
    // b is before its start: it plays on from where it would have been (30000 − 250).
    if (layer.to.kind === 'play' && layer.from.kind === 'play') {
      expect(layer.to.time).toBeCloseTo(30_000 - 250);
      expect(layer.from.time).toBeCloseTo(10_000 + 9750);
      // Two different origins, two sessions.
      expect(layer.to.session).not.toBe(layer.from.session);
    }
    expect(clipLayers([layer]).length).toBe(2);
  });

  it('lines up the dissolve window with the alignment', () => {
    const end = joined('crossDissolve', 'end');
    expect(layersAt(end, 8999)[0]!.kind).toBe('play');
    expect(layersAt(end, 9000)[0]!.kind).toBe('dissolve');
    expect(layersAt(end, 10_000)[0]!.kind).toBe('play');
    const start = joined('crossDissolve', 'start');
    expect(layersAt(start, 9999)[0]!.kind).toBe('play');
    expect(layersAt(start, 10_500)[0]!.kind).toBe('dissolve');
    expect(layersAt(start, 11_000)[0]!.kind).toBe('play');
  });

  it('puts a dip to black after the layer of its own track, going through black at the middle', () => {
    const plan = joined('dipToBlack', 'center');
    const early = layersAt(plan, 9750);
    expect(kinds(early)).toEqual(['play', 'cover']);
    expect(ofKind(early, 'play')[0]!.clipId).toBe('a');
    expect(ofKind(early, 'cover')[0]!.black).toBeCloseTo(fadeBlack(0.25));
    const middle = layersAt(plan, 10_000);
    expect(ofKind(middle, 'cover')[0]!.black).toBeCloseTo(1);
    const late = layersAt(plan, 10_250);
    expect(ofKind(late, 'play')[0]!.clipId).toBe('b');
    expect(ofKind(late, 'cover')[0]!.black).toBeCloseTo(fadeBlack(0.75));
  });

  it('fades a clip in with a start dissolve and out with an end dissolve, in its opacity', () => {
    const track = videoTrack('t', [background('bg', 0, 5000)], {
      transitions: [
        transition('x', 'crossDissolve', 1000, { edge: 'start', clip: 'bg' }),
        transition('y', 'crossDissolve', 1000, { edge: 'end', clip: 'bg' }),
      ],
    });
    const plan = input(timeline({ video: [track] }));
    expect(ofKind(layersAt(plan, 0), 'background')[0]!.placement.opacity).toBeCloseTo(0);
    expect(ofKind(layersAt(plan, 250), 'background')[0]!.placement.opacity).toBeCloseTo(ease(0.25));
    expect(ofKind(layersAt(plan, 2000), 'background')[0]!.placement.opacity).toBe(1);
    expect(ofKind(layersAt(plan, 4750), 'background')[0]!.placement.opacity).toBeCloseTo(
      1 - ease(0.75),
    );
  });

  it('puts the dip of a clip edge on its own track, covering the tracks below only', () => {
    const cards = videoTrack('c', [scene('card', 0, 5000)], {
      transitions: [transition('x', 'dipToBlack', 500, { edge: 'start', clip: 'card' })],
    });
    const below = videoTrack('lower', [background('bg', 0, 5000)]);
    const above = videoTrack('upper', [background('over', 0, 5000)]);
    const layers = layersAt(input(timeline({ video: [below, cards, above] })), 0);
    expect(kinds(layers)).toEqual(['background', 'scene', 'cover', 'background']);
    expect(ofKind(layers, 'cover')[0]!.black).toBeCloseTo(1);
    expect(ofKind(layers, 'cover')[0]!.track).toBe(1);
  });

  it('holds a card at its first or last moment past its edges', () => {
    const track = videoTrack('t', [scene('c1', 0, 5000), scene('c2', 5000, 5000)], {
      transitions: [
        transition('x', 'crossDissolve', 1000, {
          edge: 'join',
          left: 'c1',
          right: 'c2',
          align: 'center',
        }),
      ],
    });
    const layer = layersAt(input(timeline({ video: [track] })), 4750)[0]!;
    if (layer.kind !== 'dissolve' || layer.from.kind !== 'scene' || layer.to.kind !== 'scene') {
      throw new Error('a dissolve of cards');
    }
    expect(layer.from.sceneTime).toBeCloseTo(4750);
    expect(layer.to.sceneTime).toBe(0);
  });

  it('draws nothing of a transition on a disabled clip', () => {
    const plan = joined('crossDissolve', 'center');
    plan.timeline.video[0]!.clips[1]!.disabled = true;
    expect(kinds(layersAt(plan, 9750))).toEqual(['play']);
  });

  it('multiplies the opacity of the clip’s group into a start dissolve’s fade', () => {
    const track = videoTrack('t', [background('bg', 0, 5000)], {
      group: 'g',
      transitions: [transition('x', 'crossDissolve', 1000, { edge: 'start', clip: 'bg' })],
    });
    const half = videoGroup('g');
    half.adjust.opacity = { value: 0.5, keys: [] };
    const plan = input(timeline({ video: [track], groups: [half] }));
    expect(ofKind(layersAt(plan, 500), 'background')[0]!.placement.opacity).toBeCloseTo(
      0.5 * ease(0.5),
    );
    expect(ofKind(layersAt(plan, 3000), 'background')[0]!.placement.opacity).toBeCloseTo(0.5);
  });

  describe('subframes across a window edge (motion blur)', () => {
    it('are drawn by the frame’s window: a subframe past the edge does not start the mix', () => {
      const plan = joined('crossDissolve', 'center');
      // The frame at 9490 is before the window [9500, 10500); its later subframe is not mixed.
      expect(kinds(framePlanAt(plan, 9505, 9490).layers)).toEqual(['play']);
      // The frame at 9500 is in it; its earlier subframe shows the window's first moment.
      const layer = framePlanAt(plan, 9495, 9500).layers[0]!;
      expect(layer.kind).toBe('dissolve');
      if (layer.kind === 'dissolve') expect(layer.amount).toBe(0);
      // The frame at 10500 is past the window; its earlier subframe is not mixed.
      expect(kinds(framePlanAt(plan, 10_495, 10_500).layers)).toEqual(['play']);
    });

    it('show one clip of a dip to black over a whole frame, whatever its subframes’ times', () => {
      const plan = joined('dipToBlack', 'center');
      // The frame at 9990 is before the window's middle, its subframe at 10010 is past it.
      const layers = framePlanAt(plan, 10_010, 9990).layers;
      expect(ofKind(layers, 'play')[0]!.clipId).toBe('a');
      const later = framePlanAt(plan, 9995, 10_010).layers;
      expect(ofKind(later, 'play')[0]!.clipId).toBe('b');
    });
  });

  it('holds the replay at the extent’s edge in the handle of a dissolve out of the play', () => {
    const track = videoTrack('t', [gameplay('a', 0, 90_000, 100_000), scene('c', 10_000, 5000)], {
      transitions: [
        transition('x', 'crossDissolve', 1000, {
          edge: 'join',
          left: 'a',
          right: 'c',
          align: 'center',
        }),
      ],
    });
    const plan = input(timeline({ video: [track], playExtent: { start: 0, end: 100_000 } }));
    const at = (t: number) => {
      const layer = layersAt(plan, t)[0]!;
      if (layer.kind !== 'dissolve' || layer.from.kind !== 'play') throw new Error('a dissolve');
      return layer.from.time;
    };
    expect(at(9750)).toBeCloseTo(99_750);
    // Past the clip's end the replay has nothing more: it holds its last moment.
    expect(at(10_250)).toBe(100_000);
  });

  describe('a file element in the handle of a transition', () => {
    const cam = (loop: boolean) =>
      input(
        timeline({
          video: [
            videoTrack(
              'v',
              [
                element('e1', 'cam', 0, 5000, { media: { inPoint: 2000 } }),
                element('e2', 'cam', 5000, 5000, { media: { inPoint: 0 } }),
              ],
              {
                transitions: [
                  transition('x', 'crossDissolve', 1000, {
                    edge: 'join',
                    left: 'e1',
                    right: 'e2',
                    align: 'center',
                  }),
                ],
              },
            ),
          ],
        }),
        { elements: new Map([['cam', { type: 'video', asset: null, loop }]]) },
      );
    const clocks = (loop: boolean, t: number): [number | null, number | null] => {
      const layer = layersAt(cam(loop), t)[0]!;
      if (layer.kind !== 'dissolve' || layer.from.kind !== 'element') throw new Error('a dissolve');
      if (layer.to.kind !== 'element') throw new Error('a dissolve');
      return [layer.from.clock, layer.to.clock];
    };

    it('holds the clip’s first and last frame unless the element loops', () => {
      const [last, first] = clocks(false, 5250);
      // e1 is past its end: its last frame (a frame before the trimmed range ends), not more video.
      expect(last).toBeCloseTo(2000 + 5000 - FRAME);
      // e2 is inside its range: the clock is its own.
      expect(first).toBeCloseTo(250);
      const [, before] = clocks(false, 4750);
      expect(before).toBe(0);
      expect(clocks(false, 4750)[0]).toBeCloseTo(2000 + 4750);
    });

    it('goes on past the ends when the element loops (the file wraps itself)', () => {
      const [past, inside] = clocks(true, 5250);
      expect(past).toBeCloseTo(2000 + 5250);
      expect(inside).toBeCloseTo(250);
      expect(clocks(true, 4750)[1]).toBeCloseTo(-250);
    });
  });
});
