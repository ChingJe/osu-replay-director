/**
 * Every pack of the built-in sets of styles, and the standalone health bar with the avatar, as
 * the frame tree it draws in each of the states of `PACK_STATES`, in snapshot files: a change to
 * what a pack draws shows up as a change to its file, to be read and then accepted (`vitest -u`).
 * The frame is what the pack's expressions work out and does not depend on the platform or the
 * graphics card, so these are the same everywhere.
 */
import { describe, it } from 'vitest';
import { PACK_STATES, appliesTo, checkedPacks, frameIn } from './set-pack-states.ts';
import { outline } from './set-pack-outline.ts';

describe('the frames of the sets of styles', () => {
  for (const { manifest, theme } of checkedPacks()) {
    it(`${manifest.id} in its states`, async ({ expect }) => {
      // The extreme data set is read by the text box checks; its trees would add a third to the files.
      const sections = PACK_STATES.filter(
        (state) => state.extreme !== true && appliesTo(manifest, state),
      ).map((state) => `## ${state.name}\n${outline(frameIn(manifest, state, theme))}`);
      await expect(sections.join('\n')).toMatchFileSnapshot(
        `__snapshots__/sets/${manifest.id.replace('builtin:', '')}.txt`,
      );
    });
  }
});
