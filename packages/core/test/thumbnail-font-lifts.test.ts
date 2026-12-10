/**
 * Where the sets' thumbnails put their text for the font the theme gives it (`font-lifts.ts`): a
 * line is lifted by what its font is off by, in sizes of the text, and a title's room grows by
 * what it is raised. Each font is looked at in each set, from the frame the theme gives, against
 * the numbers the table says, and against the same frame in a font that is not off.
 */
import { describe, expect, it } from 'vitest';
import {
  GLYPH_DROP,
  TITLE_LIFT,
  glyphPlace,
  titlePlace,
} from '../src/style-packs/builtin/thumbnails/font-lifts.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { BUILTIN_THEMES, FONT_IDS } from '../src/theme/theme.ts';
import type { FontId } from '../src/theme/theme.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';

const MANIFESTS = {
  arc: THUMBNAIL_ARC,
  block: THUMBNAIL_BLOCK,
  hairline: THUMBNAIL_HAIRLINE,
  arcade: THUMBNAIL_ARCADE,
} as const;
type SetName = keyof typeof MANIFESTS;

const STATE = thumbnailStates().find((state) => state.name.startsWith('project, '))!;
/** A state whose title is long enough to fill the room it has, so that the room is what is drawn. */
const LONG_TITLE = thumbnailStates().find((state) => state.name === 'a very long title and name')!;

/** The node `id` of `nodes`, wherever it is. */
function find(nodes: readonly FrameNode[], id: string): FrameNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.type === 'group') {
      const inside = find(node.children, id);
      if (inside !== null) return inside;
    }
  }
  return null;
}

/** The frame of `set` with all three fonts of its theme as `font`. */
function frameIn(set: SetName, font: FontId, state = STATE): FrameNode[] {
  const own = BUILTIN_THEMES[set];
  const theme = { ...own, fonts: { display: font, body: font, numbers: font } };
  return thumbnailFrame(
    MANIFESTS[set],
    {},
    state.facts,
    state.images ?? {},
    {},
    undefined,
    null,
    theme,
  );
}

const textOf = (frame: readonly FrameNode[], id: string) => {
  const node = find(frame, id);
  if (node === null || node.type !== 'text') throw new Error(`no text ${id}`);
  return node;
};

/** The numbers of the design, in sizes of the text (the sets drew with these before the theme chose the font). */
const DROP: Record<FontId, number> = {
  nunito: 0.08,
  'saira-semi-condensed': 0.012,
  outfit: 0,
  newsreader: 0.05,
  inter: 0,
};
const LIFT: Record<FontId, number> = {
  nunito: 0.14,
  newsreader: 0.17,
  outfit: 0,
  'saira-semi-condensed': 0,
  inter: 0,
};

describe('the lift of the sets’ thumbnails for each font', () => {
  for (const set of Object.keys(MANIFESTS) as SetName[]) {
    describe(set, () => {
      const base = frameIn(set, 'inter');
      const longBase = frameIn(set, 'inter', LONG_TITLE);
      for (const font of FONT_IDS) {
        it(`puts a line of ${font} the font's drop of its size higher than one of Inter`, () => {
          const frame = frameIn(set, font);
          // The big result text of the set sits in a box of its own height.
          const node = textOf(frame, 'result-text');
          const reference = textOf(base, 'result-text');
          const lifted = node.y - reference.y;
          const group = find(frame, 'result')!;
          const groupBase = find(base, 'result')!;
          // The drop is worked in the node's own place or in its group's.
          const total = lifted + (group.y - groupBase.y);
          expect(total).toBeCloseTo(-DROP[font] * node.size, 1);
        });

        it(`raises a title of ${font} by its lift, and gives it that much more room`, () => {
          const title = textOf(frameIn(set, font, LONG_TITLE), 'title');
          const reference = textOf(longBase, 'title');
          expect(title.y - reference.y).toBeCloseTo(-LIFT[font] * title.size, 1);
          // The room it has to run down to the same bottom grows by what it is raised.
          const place = titlePlace(500)(font, { y: reference.y, size: title.size });
          expect(place.y).toBeCloseTo(title.y, 1);
          expect(place.maxHeight).toBeCloseTo(500 - title.y, 1);
        });
      }
    });
  }

  it('keeps a line of a text with no font of the table where it is, and rounds a written place to a hundredth', () => {
    expect(glyphPlace(true)(null, { y: 10, size: 50 })).toEqual({ y: 10 });
    expect(glyphPlace(true)('nunito', { y: 10, size: 33 })).toEqual({ y: 7.36 });
    expect(glyphPlace(false)('nunito', { y: 10, size: 33 })).toEqual({ y: 10 - 0.08 * 33 });
    expect(titlePlace(500)(null, { y: 100, size: 50 })).toEqual({ y: 100, maxHeight: 400 });
  });

  it('has a drop and a lift only for the fonts that need one', () => {
    expect(
      Object.entries(GLYPH_DROP)
        .filter(([, drop]) => drop > 0)
        .map(([font]) => font),
    ).toEqual(['nunito', 'saira-semi-condensed', 'newsreader']);
    expect(
      Object.entries(TITLE_LIFT)
        .filter(([, lift]) => lift > 0)
        .map(([font]) => font),
    ).toEqual(['nunito', 'newsreader']);
  });
});
