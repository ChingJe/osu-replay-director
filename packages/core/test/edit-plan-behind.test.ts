// What a card does to the picture under it (`SceneClip.behind`) in the frame plan: the layer's
// place among the tracks, and its strength through the card's fades, transitions and own motion.
import { describe, expect, it } from 'vitest';
import type { SceneClip, VideoClip, VideoTransition } from '../src/edit/edit-timeline.ts';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import { drawnPlayfieldLook } from '../src/edit/playfield-look.ts';
import { VERTICAL_RESULTS_BEHIND } from '../src/scenes/card-behind.ts';
import { background, gameplay, scene, timeline, transition, videoTrack } from './edit-fixtures.ts';
import { FRAME, input, kinds, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { ok, problemOf } from './edit-ops-fixtures.ts';

const BEHIND = { dim: 0.6, blur: 20 };
const results = (id: string, start: number, extra: Partial<SceneClip> = {}): SceneClip =>
  scene(id, start, 5000, { scene: 'results', behind: { ...BEHIND }, ...extra });

/** The play from 0 to 20 s, the cards on the track over it, a picture on the track over them. */
const over = (cards: VideoClip[], transitions: VideoTransition[] = []) =>
  timeline({
    video: [
      videoTrack('play', [gameplay('p', 0, 1000, 21_000)]),
      videoTrack('cards', cards, { transitions }),
      videoTrack('top', [background('text', 0, 20_000)]),
    ],
  });
const behindAt = (value: ReturnType<typeof over>, t: number) =>
  ofKind(layersAt(input(value), t), 'behind')[0] ?? null;

describe('the layer under a card', () => {
  it('comes right before the card, over the tracks below and under the tracks above', () => {
    const layers = layersAt(input(over([results('r', 5000)])), 7000);
    expect(kinds(layers)).toEqual(['play', 'behind', 'scene', 'background']);
    expect(layers[1]).toEqual({ kind: 'behind', track: 1, dim: 0.6, blur: 20 });
  });

  it('is no clip: what reads the clips of a plan or the look of the play is as without it', () => {
    const plain = over([results('r', 5000)]);
    delete (plain.video[1]!.clips[0] as SceneClip).behind;
    const value = over([results('r', 5000)]);
    const [with_, without] = [value, plain].map((tl) => layersAt(input(tl), 7000));
    expect(clipLayers(with_!)).toEqual(clipLayers(without!));
    expect(drawnPlayfieldLook(value, with_!)).toEqual(drawnPlayfieldLook(plain, without!));
  });

  it('is not there for a card without the field, one of 0 and 0, a disabled or an unseen one', () => {
    const none: Partial<SceneClip>[] = [
      { behind: { dim: 0, blur: 0 } },
      { disabled: true },
      { transform: { ...results('x', 0).transform, opacity: { value: 0, keys: [] } } },
    ];
    for (const extra of none) expect(behindAt(over([results('r', 5000, extra)]), 7000)).toBeNull();
    expect(behindAt(over([scene('r', 5000, 5000)]), 7000)).toBeNull();
  });

  it('comes with one value only when the other is 0', () => {
    const value = over([results('r', 5000, { behind: { dim: 0.5, blur: 0 } })]);
    expect(behindAt(value, 7000)).toEqual({ kind: 'behind', track: 1, dim: 0.5, blur: 0 });
  });
});

describe('its strength', () => {
  it('grows over the first 500 ms of the card and goes over the last 400 ms', () => {
    const value = over([results('r', 5000)]);
    const at = (t: number) => (behindAt(value, t)?.dim ?? 0) / BEHIND.dim;
    expect(at(5000)).toBe(0);
    expect(at(5125)).toBeCloseTo(0.125);
    expect(at(5250)).toBeCloseTo(0.5);
    expect(at(5500)).toBeCloseTo(1);
    expect(at(9600)).toBeCloseTo(1);
    expect(at(9800)).toBeCloseTo(0.5);
    expect(at(9999)).toBeLessThan(0.001);
  });

  it('does not grow again on the later half of a card that was cut', () => {
    const cut = ok(over([results('r', 5000)]), {
      op: 'split',
      clips: ['r'],
      at: 7000,
      alone: false,
    }).timeline;
    expect(cut.video[1]!.clips).toHaveLength(2);
    expect(behindAt(cut, 7000)?.dim).toBeCloseTo(BEHIND.dim);
    expect(behindAt(cut, 7100)?.blur).toBeCloseTo(BEHIND.blur);
  });

  it('is as strong at every frame of a cut card as of the card that was not cut', () => {
    // As the results cards of the vertical layouts are made.
    const card = results('r', 5000, { behind: { ...VERTICAL_RESULTS_BEHIND } });
    const cut = ok(over([card]), { op: 'split', clips: ['r'], at: 9000, alone: false }).timeline;
    for (let at = 8400; at < 10_000; at += FRAME) {
      expect(behindAt(cut, at)).toEqual(behindAt(over([card]), at));
    }
  });

  it('goes at the end of each piece of a cut card that fades out', () => {
    const card = results('r', 5000, { options: { exit: 'fade' } });
    const cut = ok(over([card]), { op: 'split', clips: ['r'], at: 9000, alone: false }).timeline;
    expect(behindAt(cut, 8999)!.dim).toBeLessThan(BEHIND.dim / 100);
    expect(behindAt(over([card]), 8999)!.dim).toBeCloseTo(BEHIND.dim);
  });

  it('tells an earlier piece of a card that was cut where the whole card ends', () => {
    const cut = ok(over([results('r', 5000)]), {
      op: 'split',
      clips: ['r'],
      at: 7000,
      alone: false,
    }).timeline;
    const layerAt = (t: number) => ofKind(layersAt(input(cut), t), 'scene')[0]!;
    const second = cut.video[1]!.clips[1]!;
    expect(layerAt(6000).timedLength).toBe(5000);
    expect(layerAt(8000).timedLength).toBeUndefined();
    second.start += 100;
    expect(layerAt(6000).timedLength).toBeUndefined();
  });

  it('follows the opacity and the fades of the card', () => {
    const half = { ...results('x', 0).transform, opacity: { value: 0.5, keys: [] } };
    expect(behindAt(over([results('r', 5000, { transform: half })]), 7000)?.blur).toBeCloseTo(10);
    const faded = over([results('r', 5000, { fadeInMs: 2000 })]);
    const card = ofKind(layersAt(input(faded), 6000), 'scene')[0]!;
    expect(card.placement.opacity).toBeGreaterThan(0);
    expect(card.placement.opacity).toBeLessThan(1);
    expect(behindAt(faded, 6000)?.dim).toBeCloseTo(BEHIND.dim * card.placement.opacity);
  });

  it('follows a dissolve at the end of the card, and is under the black of a dip', () => {
    const edge = { edge: 'end', clip: 'r' } as const;
    const dissolve = over([results('r', 5000)], [transition('x', 'crossDissolve', 2000, edge)]);
    expect(behindAt(dissolve, 9000)?.dim).toBeCloseTo(BEHIND.dim * 0.5);
    const dip = over([results('r', 5000)], [transition('x', 'dipToBlack', 2000, edge)]);
    const layers = layersAt(input(dip), 9000);
    expect(kinds(layers)).toEqual(['play', 'behind', 'scene', 'cover', 'background']);
    expect(ofKind(layers, 'behind')[0]!.dim).toBeCloseTo(BEHIND.dim);
  });

  it('mixes two cards that dissolve into each other as the cards themselves are mixed', () => {
    const join = { edge: 'join', left: 'a', right: 'b', align: 'start' } as const;
    // The later card has been on for 2 s where the join starts, so that only the mix changes.
    const later = results('b', 5000, { inPoint: 2000, behind: { dim: 0.2, blur: 40 } });
    const value = over(
      [results('a', 0, { duration: 5000 }), later],
      [transition('x', 'crossDissolve', 1000, join)],
    );
    const layers = layersAt(input(value), 5500);
    expect(kinds(layers)).toEqual(['play', 'behind', 'dissolve', 'background']);
    const mix = ofKind(layers, 'dissolve')[0]!.amount;
    // The first card is over by then (held at its last moment, faded out), so it adds nothing.
    expect(ofKind(layers, 'behind')[0]!.dim).toBeCloseTo(0.2 * mix);
    expect(ofKind(layers, 'behind')[0]!.blur).toBeCloseTo(40 * mix);
  });

  it('is each card’s own: changing one of two cards leaves the frames of the other', () => {
    const before = over([results('a', 0), results('b', 6000)]);
    const after = over([results('a', 0, { behind: { dim: 1, blur: 90 } }), results('b', 6000)]);
    expect(behindAt(after, 2000)).toMatchObject({ dim: 1, blur: 90 });
    for (const t of [6100, 8000, 10_900]) {
      expect(layersAt(input(after), t)).toEqual(layersAt(input(before), t));
    }
  });

  it('is a subframe’s own under motion blur', () => {
    const value = input(over([results('r', 5000)]));
    const dimAt = (t: number) => ofKind(framePlanAt(value, t, 5100).layers, 'behind')[0]!.dim;
    expect(dimAt(5110)).toBeGreaterThan(dimAt(5100));
  });
});

describe('the field as stored', () => {
  const stored = (behind: unknown) => over([results('r', 5000, { behind: behind as never })]);

  it('passes the check within the bounds of a background clip', () => {
    expect(problemOf(stored({ dim: 1, blur: 100 }))).toBeNull();
    for (const wrong of [{ dim: 1.1, blur: 0 }, { dim: 0, blur: 101 }, { dim: 0.5 }, 0.5, null]) {
      expect(problemOf(stored(wrong)), JSON.stringify(wrong)).toMatch(/behind/);
    }
    expect(problemOf(stored({ dim: 0.5, blur: 1, tint: 1 }))).toMatch(/behind/);
  });

  it('is a card’s only', () => {
    const value = over([]);
    (value.video[2]!.clips[0] as unknown as SceneClip).behind = { ...BEHIND };
    expect(problemOf(value)).toMatch(/video\[2\]\.clips\[0\]/);
  });
});
