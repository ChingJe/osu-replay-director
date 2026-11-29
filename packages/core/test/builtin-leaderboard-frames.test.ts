/**
 * The leaderboards of the Classic, Avatar + grade, Compact and Showcase cards styles as the frame
 * tree each draws in the states that matter to a leaderboard (the first rows of the list, no
 * leaderboard, and a list that follows the play at the top, scrolled, in the middle of a swap,
 * below the last score, at the last place and shorter than the rows), in snapshot files: a change
 * to what a pack draws shows up as a change to its file, to be read and then accepted (`vitest -u`).
 */
import { describe, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { outline } from './set-pack-outline.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';

/** The states of the checks a leaderboard has: not the ones of other elements or of the sets' rows. */
const STATES = PACK_STATES.filter(
  (state) => state.name === 'normal' || state.name === 'no-api' || state.name.startsWith('follow-'),
);

describe('the frames of the leaderboard styles that follow the play', () => {
  for (const name of ['classic', 'compact', 'avatar', 'card']) {
    const { manifest } = BUILTIN_PACKS.find(
      (entry) => entry.manifest.id === `builtin:leaderboard.${name}`,
    )!;
    it(`${manifest.id} in its states`, async ({ expect }) => {
      const sections = STATES.filter((state) => appliesTo(manifest, state)).map(
        (state) => `## ${state.name}\n${outline(frameIn(manifest, state, CLASSIC_THEME))}`,
      );
      await expect(sections.join('\n')).toMatchFileSnapshot(
        `__snapshots__/leaderboards/${name}.txt`,
      );
    });
  }
});
