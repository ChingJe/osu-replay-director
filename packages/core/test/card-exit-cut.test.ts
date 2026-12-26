import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { sceneClock, sceneTimingOf, timedLength } from '../src/style-packs/scene-timing.ts';
import { EXITING_CARDS, exitsOf } from './card-exit-fixtures.ts';
import { lookOfCard } from './card-fixtures.ts';
import { scene, timeline, videoTrack } from './edit-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';
import { FRAME, input, layersAt, ofKind } from './edit-plan-fixtures.ts';

const START = 2000;
const LENGTH = 6000;

const whole = (): EditTimeline =>
  timeline({ video: [videoTrack('main', [scene('r', START, LENGTH)])] });

const cutAt = (at: number): EditTimeline =>
  ok(whole(), { op: 'split', clips: ['r'], at: START + at, alone: false }).timeline;

const piecesOf = (value: EditTimeline) => value.video[0]!.clips as SceneClip[];

const manifest = EXITING_CARDS.find(({ id }) => id === 'builtin:results.arc')!;

/** What the card's style is run with at every frame the card is on. */
function clocks(value: EditTimeline, exit: string, from = START, to = START + LENGTH) {
  const params = paramValues(manifest, { exit }, lookOfCard(manifest.id).theme);
  const timing = sceneTimingOf({ ...manifest, scene: manifest.scene! }, params);
  const planned = input(value);
  const shown: { time: number; length: number; exitAt: number; leaving: boolean }[] = [];
  for (let at = from; at < to - FRAME / 2; at += FRAME) {
    const layer = ofKind(layersAt(planned, at), 'scene')[0]!;
    const length = timedLength(timing, layer.sceneDuration, layer.cardLength);
    const clock = sceneClock(timing, layer.sceneTime, length);
    shown.push({
      time: clock.time,
      length: clock.length,
      exitAt: clock.exitAt,
      leaving: clock.time >= clock.exitAt,
    });
  }
  return shown;
}

describe('a card that leaves by itself, cut in two', () => {
  const owns = exitsOf(manifest)
    .map(({ value }) => value)
    .filter((value) => value !== 'fade');

  // A first piece shorter than the card's natural length, one longer, and one near its end.
  it.each([1000, 4000, LENGTH - 1000])('plays as the whole card at every frame (%i ms)', (at) => {
    for (const exit of owns) {
      expect(clocks(cutAt(at), exit)).toEqual(clocks(whole(), exit));
    }
  });

  it('plays as the whole card when it is cut into three', () => {
    const three = ok(cutAt(2000), {
      op: 'split',
      clips: [piecesOf(cutAt(2000))[1]!.id],
      at: START + 4000,
      alone: false,
    }).timeline;
    expect(piecesOf(three)).toHaveLength(3);
    for (const exit of owns) expect(clocks(three, exit)).toEqual(clocks(whole(), exit));
  });

  it('goes on into a later piece with a look and an Exit of its own', () => {
    const changed = cutAt(4000);
    const second = piecesOf(changed)[1]!;
    second.styleId = 'builtin:results.block';
    second.options = { exit: 'fade' };
    for (const exit of owns) {
      const first = clocks(changed, exit, START, START + 4000);
      expect(first).toEqual(clocks(whole(), exit, START, START + 4000));
    }
  });

  it('goes on into a later piece that was moved to another track', () => {
    const moved = cutAt(4000);
    const second = piecesOf(moved).pop()!;
    moved.video.push(videoTrack('above', [second]));
    for (const exit of owns) {
      const first = clocks(moved, exit, START, START + 4000);
      expect(first).toEqual(clocks(whole(), exit, START, START + 4000));
    }
  });

  /** The first piece leaves before its own end. */
  const leaves = (value: EditTimeline, end: number) => {
    for (const exit of owns) {
      const first = clocks(value, exit, START, START + end);
      expect(first.some(({ leaving }) => leaving)).toBe(true);
    }
  };

  it('leaves at the end of its first piece once the pieces are pulled apart', () => {
    const apart = cutAt(4000);
    piecesOf(apart)[1]!.start += 1000;
    leaves(apart, 4000);
  });

  it('leaves at the end of its first piece when the later one is not on screen', () => {
    const disabled = cutAt(4000);
    piecesOf(disabled)[1]!.disabled = true;
    leaves(disabled, 4000);
    const hidden = cutAt(4000);
    hidden.video.push({ ...videoTrack('off', [piecesOf(hidden).pop()!]), disabled: true });
    leaves(hidden, 4000);
  });

  it('leaves at the end of its first piece when the middle one of three is disabled', () => {
    const three = ok(cutAt(2000), {
      op: 'split',
      clips: [piecesOf(cutAt(2000))[1]!.id],
      at: START + 4000,
      alone: false,
    }).timeline;
    piecesOf(three)[1]!.disabled = true;
    leaves(three, 2000);
  });

  it('leaves at the end of its first piece when another card follows', () => {
    const other = timeline({
      video: [videoTrack('main', [scene('r', START, 4000), scene('p', START + 4000, 2000)])],
    });
    leaves(other, 4000);
  });
});
