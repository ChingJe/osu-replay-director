/**
 * `Exit: Fade` draws every built-in card as the released cards were drawn: the hashes were
 * recorded before the cards had another way out.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS, cardDrawer, lengthsOf, momentsOf } from './card-fade-fixtures.ts';

const FPS = 10;

describe('a card that leaves by Fade', () => {
  it('is drawn as it was, in every card and at clips of every length', async () => {
    const hashes: Record<string, string> = {};
    for (const manifest of CARD_MANIFESTS) {
      const draw = cardDrawer(manifest);
      for (const length of lengthsOf(manifest)) {
        const hash = createHash('sha256');
        for (const time of momentsOf(length, FPS)) hash.update(draw(time, length));
        hashes[`${manifest.id}|${length}`] = hash.digest('hex').slice(0, 16);
      }
    }
    expect(Object.keys(hashes)).toHaveLength(3 * CARD_MANIFESTS.length);
    await expect(`${JSON.stringify(hashes, null, 2)}\n`).toMatchFileSnapshot(
      './__snapshots__/card-fade-exit.json',
    );
  }, 60_000);
});
