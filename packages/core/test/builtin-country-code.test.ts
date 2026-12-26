/**
 * With the country written as its code the built-in styles draw exactly what they drew before they
 * could draw a flag, so that stored projects, layout presets and thumbnails keep their frames. The
 * files pin a digest of each whole frame, recorded from the styles as they were before the option.
 */
import { createHash } from 'node:crypto';
import { describe, it } from 'vitest';
import { COUNTRY_STYLES, countryCases } from './country-code-cases.ts';

describe('the built-in styles with the country as its code', () => {
  it('are the seven looks of the player element and Classic, the player cards and the thumbnails', ({
    expect,
  }) => {
    expect(COUNTRY_STYLES).toHaveLength(22);
  });

  for (const manifest of COUNTRY_STYLES) {
    it(`${manifest.id} draws as before the option`, async ({ expect }) => {
      const lines = countryCases(manifest, 'code').map(({ name, frame }) => {
        const text = JSON.stringify(frame(), (key, value: unknown) =>
          key === 'item' ? undefined : value,
        );
        return `${name} | ${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
      });
      await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
        `__snapshots__/country-code/${manifest.id.replace('builtin:', '')}.txt`,
      );
    });
  }
});
