/** The ways a card leaves besides fading out: each is over in time and leaves nothing behind. */
import { describe, expect, it } from 'vitest';
import { LONG_AND_WIDE, timeOf } from '../src/style-folders/card-states.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { aroundCard, EXITING_CARDS, exitFrames, exitsOf, seen } from './card-exit-fixtures.ts';
import { AUTO, OFFLINE, ONLINE } from './card-fixtures.ts';
import { PAIR_CARD_LOOKS } from './vertical-fixtures.ts';

/** How long the movements of each way out take, ms. */
const MOVEMENTS: Readonly<Record<string, number>> = {
  'arc.rewind': 360,
  'arc.sink': 320,
  'block.blockByBlock': 420,
  'block.drop': 420,
  'hairline.drawBack': 440,
  'hairline.closeIn': 380,
  'arcade.split': 380,
  'arcade.slideOut': 400,
  'riso.misprint': 420,
  'riso.sheetOut': 420,
  'visor.bracketsClose': 410,
  'visor.bracketsOpen': 360,
  'facet.split': 380,
  'facet.slideOut': 360,
};

/** How long before the end of the clip a card of each type is out, ms. */
const EARLY: Readonly<Record<string, number>> = { playerCard: 0, beatmapCard: 300, results: 600 };

const lookOf = ({ id }: StylePackManifest): string =>
  id.split('.')[1]!.replace(/(?:-pair)?(?:-vertical)?$/, '');

const STATES: readonly [string, SceneData][] = [
  ['with the website', ONLINE],
  ['without it', OFFLINE],
  ['as Auto', AUTO],
  ['with long names and big numbers', LONG_AND_WIDE],
];

/** How long after its movements what left the frame is clear round it too, ms. */
const vanishAfter = ({ type }: StylePackManifest): number => (EARLY[type] === 0 ? 0 : 30);

/** Where in a clip `length` ms long the movements of a way out are over. */
function outAt(manifest: StylePackManifest, exit: string, out: number, length: number): number {
  const ms = MOVEMENTS[`${lookOf(manifest)}.${exit}`]!;
  // A player card stays to the end, so its movements are over before a video's last frame.
  const move = EARLY[manifest.type] === 0 ? ms - 34 : ms;
  return Math.max(0, length - out) + move;
}

/** The first and last frames of a video at 30, 60 and 120 fps from `from` to the end. */
function framesFrom(from: number, length: number): number[] {
  const moments = [from, length - 0.001];
  for (const fps of [30, 60, 120]) {
    const step = 1000 / fps;
    moments.push(Math.ceil(from / step) * step, (Math.ceil(length / step) - 1) * step);
  }
  return moments.filter((time) => time >= from && time < length);
}

describe('the ways out of the cards', () => {
  it('are two for each card that leaves, after the fade', () => {
    expect(EXITING_CARDS.filter(({ plays }) => plays === undefined)).toHaveLength(28);
    // Of a look's cards of two plays, the opening card of vertical videos stays for the play.
    expect(EXITING_CARDS.filter(({ plays }) => plays === 2)).toHaveLength(
      PAIR_CARD_LOOKS.length * 3,
    );
    for (const manifest of EXITING_CARDS) {
      const choices = exitsOf(manifest).map(({ value }) => `${lookOf(manifest)}.${value}`);
      expect(choices[0], manifest.id).toBe(`${lookOf(manifest)}.fade`);
      expect(Object.keys(MOVEMENTS), manifest.id).toEqual(expect.arrayContaining(choices.slice(1)));
    }
  });

  for (const manifest of EXITING_CARDS) {
    const { natural } = manifest.scene!;
    for (const { value } of exitsOf(manifest).slice(1)) {
      it(`${manifest.id} by ${value}: nothing is left when it is out`, () => {
        for (const [state, data] of STATES) {
          const card = exitFrames(manifest, value, data);
          const { out } = card.timing;
          expect(out).toBe(MOVEMENTS[`${lookOf(manifest)}.${value}`]! + EARLY[manifest.type]!);
          expect(card.timing.fade).toBe(false);
          const round = aroundCard(manifest.box);
          // Shorter than the entrance and the exit together, natural, and three times as long.
          for (const length of [900, natural, 3 * natural]) {
            const done = outAt(manifest, value, out, length);
            for (const time of framesFrom(done, length)) {
              const left = seen(card.at(time, length), manifest.box);
              expect(left, `${state}, ${length} ms, at ${time}`).toEqual([]);
            }
            for (const time of framesFrom(done + vanishAfter(manifest), length)) {
              const left = seen(card.at(time, length), manifest.box, round);
              expect(left, `drawn smaller: ${state}, ${length} ms, at ${time}`).toEqual([]);
            }
          }
          // It was there to leave.
          const before = card.at(natural - out, natural);
          expect(seen(before, manifest.box).length, state).toBeGreaterThan(3);
        }
      });
    }
  }

  it('take a small icon away with the words beside it, by Draw back', () => {
    for (const [id, icon] of [
      ['builtin:beatmapCard.hairline', 'ranked-top'],
      ['builtin:results.hairline-vertical', 'globe-ring'],
    ] as const) {
      const manifest = EXITING_CARDS.find((card) => card.id === id)!;
      const card = exitFrames(manifest, 'drawBack', ONLINE);
      const { natural } = manifest.scene!;
      const start = natural - card.timing.out;
      expect(seen(card.at(start, natural), manifest.box), id).toContain(icon);
      // The words are gone 240 ms into the way out, the lines of the card only later.
      const later = seen(card.at(start + 240, natural), manifest.box);
      expect(later, id).not.toContain(icon);
      expect(later.length, id).toBeGreaterThan(0);
    }
  });

  it('are looked at by the checks of a style while the card is leaving', () => {
    for (const manifest of EXITING_CARDS) {
      const card = exitFrames(manifest, exitsOf(manifest)[1]!.value, ONLINE);
      const { natural } = manifest.scene!;
      const state = { name: 'leaving', data: ONLINE, options: {}, time: 'exit' } as const;
      const at = timeOf(state, manifest);
      expect(at, manifest.id).toBeGreaterThan(natural - card.timing.out);
      expect(seen(card.at(at, natural), manifest.box).length, manifest.id).toBeGreaterThan(0);
      const fading = timeOf({ ...state, options: { exit: 'fade' } }, manifest);
      expect(fading, manifest.id).toBe(natural - 200);
    }
  });
});
