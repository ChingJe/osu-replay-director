import { describe, expect, it } from 'vitest';
import { clipLayers } from '../src/edit/frame-plan.ts';
import { ease, fadeBlack } from '../src/edit/plan/window-math.ts';
import { background, gameplay, scene, timeline, transition, videoTrack } from './edit-fixtures.ts';
import { input, kinds, layersAt, ofKind } from './edit-plan-fixtures.ts';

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
});
