/**
 * The new cards as the frame tree they draw in each of the states of `statesOf`, in snapshot
 * files: a change to what a card draws shows up as a change to its file, to be read and then
 * accepted (`vitest -u`). The frame is what the pack's expressions work out (the texts measured
 * with the fixtures' fixed-width font) and does not depend on the platform or the graphics card.
 */
import { describe, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { cardFrame } from './card-fixtures.ts';
import { CHECKED_LOOKS } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { outline } from './set-pack-outline.ts';

describe('the frames of the new cards', () => {
  for (const manifest of CARD_MANIFESTS) {
    const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
    it(`${manifest.id} in its states`, async ({ expect }) => {
      // The extreme data set is read by the text box checks; its trees would add a third to the files.
      const sections = statesOf(manifest)
        .filter((state) => state.extreme !== true)
        .map((state) => {
          const time = timeOf(state, manifest);
          const frame = cardFrame(manifest, state.data, state.options, time, theme);
          return `## ${state.name} (${time} ms)\n${outline(frame)}`;
        });
      await expect(sections.join('\n')).toMatchFileSnapshot(
        `__snapshots__/cards/${manifest.id.replace('builtin:', '')}.txt`,
      );
    });
  }
});
