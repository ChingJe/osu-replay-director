/**
 * A clip of a side block (the strain graph, the leaderboard or the keys) that a project or a layout
 * preset stored in a box other than the one the built-in layout presets now use is drawn as it
 * always was: the natural box, one stretched or shrunk in width, one at 7/8 of the natural size
 * (the first versions' presets) and a narrow one kept from another style. The trees are in
 * snapshot files made before the layout presets' boxes changed, so that they show nothing of the
 * change; a difference in one of them is a clip that looks other than it did.
 */
import { describe, it } from 'vitest';
import { SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { setDrawing, state } from './set-pack-draw.ts';
import { outline } from './set-pack-outline.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** The boxes a stored clip of `type` can have, named for the snapshot. */
function storedBoxes(type: 'strainGraph' | 'leaderboard' | 'keys'): Record<string, Size> {
  const { width, height } = SET_BOXES[type];
  return {
    natural: { width, height },
    wider: { width: width + 36, height },
    narrower: { width: width - 24, height },
    'seven-eighths': { width: width * 0.875, height: height * 0.875 },
    narrow: { width: 72, height: 160 },
  };
}

describe('the side blocks as stored in boxes of any size', () => {
  for (const { tokens } of CHECKED_SETS) {
    const { pack } = setDrawing(tokens);
    for (const type of ['strainGraph', 'leaderboard', 'keys'] as const) {
      it(`${tokens.id} ${type}`, async ({ expect }) => {
        const sections = Object.entries(storedBoxes(type)).map(
          ([name, box]) =>
            `## ${name} ${box.width}x${box.height}\n${outline(frameIn(pack(type), state('normal', { box }), tokens.theme))}`,
        );
        await expect(sections.join('\n')).toMatchFileSnapshot(
          `__snapshots__/stored-boxes/${type}.${tokens.id}.txt`,
        );
      });
    }
  }
});
