/** How the cards move on their way out: from where they stand, and to the recorded pictures. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import {
  aroundCard,
  EXITING_CARDS,
  exitFrames,
  exitsOf,
  shownBoxes,
} from './card-exit-fixtures.ts';
import { OFFLINE, ONLINE } from './card-fixtures.ts';

/** How long before the end of the clip a card of each type is out, ms. */
const EARLY: Readonly<Record<string, number>> = { playerCard: 0, beatmapCard: 300, results: 600 };

const ownExits = (manifest: StylePackManifest): string[] =>
  exitsOf(manifest)
    .map(({ value }) => value)
    .filter((value) => value !== 'fade');

/** The card's own group as the frame has it: where it stands and how opaque it is. */
function cardGroup(nodes: readonly FrameNode[]) {
  const card = nodes.find((node) => node.id === 'card')!;
  const { x, y, translate = [0, 0], scaleX, scaleY, opacity } = card;
  return { x, y, translate, scaleX, scaleY, opacity };
}

describe('the movements of the ways out of the cards', () => {
  it('start from where everything stands', () => {
    for (const manifest of EXITING_CARDS) {
      const { natural } = manifest.scene!;
      for (const exit of ownExits(manifest)) {
        for (const data of [ONLINE, OFFLINE]) {
          const card = exitFrames(manifest, exit, data);
          const start = natural - card.timing.out;
          const view = aroundCard(manifest.box);
          const before = shownBoxes(card.at(start - 0.5, natural), view);
          const after = shownBoxes(card.at(start + 0.5, natural), view);
          const name = `${manifest.id} by ${exit}`;
          expect(
            after.map(({ id }) => id),
            name,
          ).toEqual(before.map(({ id }) => id));
          const jumps = before.filter(({ box }, i) =>
            box.some((edge, side) => Math.abs(edge - after[i]!.box[side]!) >= 2),
          );
          expect(
            jumps.map(({ id }) => id),
            name,
          ).toEqual([]);
        }
      }
    }
  });

  // Arc's Sink is the one that lets the whole card down.
  it('leave the card as a whole where it is', () => {
    for (const manifest of EXITING_CARDS) {
      const { natural } = manifest.scene!;
      for (const exit of ownExits(manifest).filter((value) => value !== 'sink')) {
        const card = exitFrames(manifest, exit, ONLINE);
        const start = natural - card.timing.out;
        const standing = cardGroup(card.at(start - 1, natural));
        for (let time = start; time < natural; time += 50) {
          expect(cardGroup(card.at(time, natural)), `${manifest.id} by ${exit}`).toEqual(standing);
        }
      }
    }
  });

  it('are drawn as recorded in the middle of each', async () => {
    const hashes: Record<string, string> = {};
    for (const manifest of EXITING_CARDS) {
      const { natural } = manifest.scene!;
      for (const exit of ownExits(manifest)) {
        const card = exitFrames(manifest, exit, ONLINE);
        const { out } = card.timing;
        const middle = natural - out + (out - EARLY[manifest.type]!) / 2;
        const frame = JSON.stringify(card.at(middle, natural));
        hashes[`${manifest.id}|${exit}`] = createHash('sha256')
          .update(frame)
          .digest('hex')
          .slice(0, 16);
      }
    }
    expect(Object.keys(hashes)).toHaveLength(2 * EXITING_CARDS.length);
    await expect(`${JSON.stringify(hashes, null, 2)}\n`).toMatchFileSnapshot(
      './__snapshots__/card-exit-middle.json',
    );
  });
});
