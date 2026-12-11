/**
 * The shape of the mods row of the four thumbnails: with any mods and fonts the plates stay in the
 * row's room (the 520 px from the player block's left edge) as the unit measurer sees them, there
 * is a text for each plate, and rows of four or more badges use the form that shrinks to its room.
 * The measurer has no kerning and measures narrow, so it does not see the overflow the plain row
 * had; the real renderer's check in the look e2e (plates in the room, each chip's text on its
 * plate) is the proof of that, and this does not check that a text is on its plate.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { modPlates } from '../../../test-support/thumbnail-mod-plates.ts';
import { BUILTIN_THEMES, FONT_IDS, FONT_ROLES } from '../src/theme/theme.ts';
import type { FontId, FontRole } from '../src/theme/theme.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { find, thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { WEBSITE_VALUES, played } from './thumbnail-states.ts';

const LEFT = 718;
const RIGHT = LEFT + 520;
const SETS = [
  ['arc', THUMBNAIL_ARC],
  ['block', THUMBNAIL_BLOCK],
  ['hairline', THUMBNAIL_HAIRLINE],
  ['arcade', THUMBNAIL_ARCADE],
] as const;

type Fonts = Record<FontRole, FontId>;

/** The fonts of the set's own theme, each role in each font, and the three roles in one font. */
function combinations(own: Fonts): Fonts[] {
  const found: Fonts[] = [own];
  for (const role of FONT_ROLES) for (const font of FONT_IDS) found.push({ ...own, [role]: font });
  for (const font of FONT_IDS) found.push({ display: font, body: font, numbers: font });
  return found;
}

function textsOf(nodes: readonly FrameNode[], id: string): string[] {
  return nodes.flatMap((node) => [
    ...(node.id === id ? [(node as TextFrame).text] : []),
    ...(node.type === 'group' ? textsOf(node.children, id) : []),
  ]);
}

/** Heavy sets of mods: the longest acronym there is (a rate) first, up to eleven mods. */
const ROWS = [
  'DT(1.37x)',
  'DT(1.37x)HR',
  'HDDT(1.37x)HR',
  'DT(1.37x)HRFL',
  'DT(1.37x)HRFLHD',
  'DT(1.37x)HRFLHDSD',
  'DT(1.37x)HRFLHDSDSO',
  'DT(1.37x)HRFLHDSDSOEZ',
  'HDDTHRFLSDSOEZNFTDCL',
];

describe.each(SETS)('the mods row of %s', (name, set) => {
  const own = { ...BUILTIN_THEMES[name].fonts } as Fonts;
  for (const fonts of combinations(own)) {
    for (const size of [undefined, 72]) {
      it.each(ROWS)(
        `stays in its room in ${JSON.stringify(fonts)}, Mods size ${size ?? 'default'}, with %s`,
        (mods) => {
          const theme = { ...BUILTIN_THEMES[name], fonts };
          const frame = thumbnailFrame(
            set,
            size === undefined ? {} : { modsSize: size },
            played(0, 0, { ...WEBSITE_VALUES, mods }),
            {},
            {},
            fontMeasurer(fonts),
            null,
            theme,
          );
          const plates = modPlates(frame);
          expect(plates.length).toBeGreaterThan(0);
          // A hair of slack for the whole-pixel steps of the shrink.
          for (const [x0, , x1] of plates) {
            expect(x0).toBeGreaterThanOrEqual(LEFT - 0.01);
            expect(x1).toBeLessThanOrEqual(RIGHT + 0.01);
          }
          // The form that fits is used from the fourth badge on, and at any count with a larger row.
          expect(find(frame, 'mods-fit') !== undefined).toBe(size === 72 || plates.length > 3);
          const texts = textsOf(frame, 'mod-text').concat(textsOf(frame, 'mod-badge-text'));
          expect(texts.length).toBe(plates.length);
        },
      );
    }
  }
});
