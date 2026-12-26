/**
 * With `Gem facets` off the Facet styles draw exactly what they drew before they had the option, so
 * that a project or a layout preset made then keeps its frames. The files pin a digest of each
 * whole frame, recorded from the styles as they were before the option. The two leaderboards were
 * recorded again for the dark red of the misses in the play's own row, the only difference.
 */
import { createHash } from 'node:crypto';
import { describe, it } from 'vitest';
import { GEM_STYLE_IDS, gemCases, packOf } from './gem-facets-cases.ts';

describe('the built-in Facet styles with Gem facets off', () => {
  for (const id of GEM_STYLE_IDS) {
    it(`${id} draws as before the option`, async ({ expect }) => {
      const lines = gemCases(packOf(id), false).map(({ name, frame }) => {
        // The rows' data is not drawn.
        const text = JSON.stringify(frame(), (key, value: unknown) =>
          key === 'item' ? undefined : value,
        );
        return `${name} | ${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
      });
      await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
        `__snapshots__/gem-facets-off/${id.replace('builtin:', '')}.txt`,
      );
    });
  }
});
