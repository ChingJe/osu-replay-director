/**
 * The standalone leaderboards (Classic, Compact, Cards) and the info bar (Broadcast) with their
 * `Show mods` option off draw exactly what they drew before they had the option, so that a project
 * or a layout preset made then keeps its frames. The file pins a digest of each whole frame, in every
 * state of `PACK_STATES` (the extreme ones included) and under the measurer the state asks for, the
 * real fonts and the pessimistic one; it was recorded from the styles as they were before the option, and a
 * change to what they draw with the option off shows up as a changed line.
 */
import { createHash } from 'node:crypto';
import { describe, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { DIRECTOR_THEME } from '../src/theme/theme.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';

const IDS = [
  'builtin:leaderboard.classic',
  'builtin:leaderboard.compact',
  'builtin:leaderboard.card',
  'builtin:mapInfo.broadcast',
];

const REAL_FONTS = fontMeasurer(DIRECTOR_THEME.fonts);

describe('the built-in styles with Show mods off', () => {
  for (const id of IDS) {
    it(`${id} draws as before the option`, async ({ expect }) => {
      const manifest = BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!.manifest;
      const lines = PACK_STATES.filter((state) => appliesTo(manifest, state)).flatMap((state) =>
        [
          ['default', state.measurer],
          ['real fonts', REAL_FONTS],
          ['pessimistic', PESSIMISTIC_MEASURER],
        ].map(([name, measurer]) => {
          const off = {
            ...state,
            params: { ...state.params, showMods: false },
            ...(measurer === undefined ? {} : { measurer }),
          };
          // The whole frame, the widths and shrinks of its texts included; the rows' data is not drawn.
          const frame = frameIn(manifest, off as typeof state, DIRECTOR_THEME);
          const text = JSON.stringify(frame, (key, value) => (key === 'item' ? undefined : value));
          const digest = createHash('sha256').update(text).digest('hex').slice(0, 16);
          return `${state.name} | ${name} | ${digest}`;
        }),
      );
      await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
        `__snapshots__/show-mods-off/${id.replace('builtin:', '')}.txt`,
      );
    });
  }
});
