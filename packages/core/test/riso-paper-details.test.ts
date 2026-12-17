/**
 * Small details of Riso's paper drawing: the second ink of a difficulty meter has the meter's
 * corner radius, the second ink's copy of a text is ink with no shadow of its own, and the
 * dividers of the hit error's count row stand on their cell's edge the same way.
 */
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { Motions } from '../src/style-packs/builtin/cards/motion.ts';
import { topPlayRow } from '../src/style-packs/builtin/cards/parts/top-play.ts';
import { Tests } from '../src/style-packs/builtin/cards/tests.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { RISO_TOKENS } from '../src/style-packs/builtin/sets/riso.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type {
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { ONLINE, cardFrame } from './card-fixtures.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { played } from './thumbnail-states.ts';

const RISO = CARD_LOOKS.find((look) => look.id === 'riso')!;

describe('the difficulty meters of the results card', () => {
  const pack = CARD_MANIFESTS.find((manifest) => manifest.id === 'builtin:results.riso')!;
  const frame = cardFrame(pack, ONLINE, {}, pack.scene!.settle!, RISO.theme);

  it.each(['cs', 'ar', 'od', 'hp'])(
    'has the same radius on its track and its second ink (%s)',
    (field) => {
      const track = find<RectFrame>(frame, `diff-${field}-track`)!;
      const ink = find<RectFrame>(frame, `diff-${field}-ink`)!;
      expect(track.radius).toEqual([0, 0, 0, 0]);
      expect(ink.radius).toEqual(track.radius);
    },
  );
});

describe('the pp of the thumbnail on paper', () => {
  const frame = thumbnailFrame(THUMBNAIL_BY_LOOK.riso, {}, played(3, 0));

  it.each(['pp-text', 'pp-fc'])('has a second ink copy with no shadow (%s)', (id) => {
    const text = find<TextFrame>(frame, id);
    expect(text, id).toBeDefined();
    expect(text!.shadow ?? null, id).toBeNull();
    const copy = find<TextFrame>(frame, `${id}-ink`);
    expect(copy, `${id}-ink`).toBeDefined();
    expect(copy!.shadow ?? null, `${id}-ink`).toBeNull();
  });
});

describe('the dividers of the hit error counts on paper', () => {
  const { draw } = setDrawing(RISO_TOKENS);

  /** The centres of the dividers a state draws, in order. */
  const centres = (frame: FrameNode[], count: number): number[] =>
    Array.from({ length: count }, (_, at) => {
      const line = find<RectFrame>(frame, `divider-${at + 1}`)!;
      return line.x + line.width / 2;
    });

  it('are centred on their cell edges with the slider breaks counted', () => {
    const [one, two, three] = centres(draw('hitError'), 3);
    expect(three! - two!).toBeCloseTo(two! - one!, 6);
  });

  it('are centred on their cell edges without them, and the third is not drawn', () => {
    const frame = draw('hitError', state('normal', { params: { sliderBreaks: false } }));
    expect(find(frame, 'divider-3')).toBeUndefined();
    const [one, two] = centres(frame, 2);
    // The three cells are as wide as the distance between the edges.
    expect(two! - one!).toBeCloseTo(find<GroupFrame>(frame, 'ok')!.width, 6);
  });

  it('have the same width, the third included', () => {
    const both = draw('hitError');
    expect(find<RectFrame>(both, 'divider-3')!.width).toBe(
      find<RectFrame>(both, 'divider-1')!.width,
    );
  });
});

describe('the top plays of a look with the paper row kind', () => {
  it('say so when the look has no paper tokens', () => {
    const { paper: _paper, ...withoutPaper } = RISO;
    const context = { tokens: withoutPaper, motions: new Motions(), tests: new Tests() };
    expect(() => topPlayRow(context, { id: 'row', width: 360, height: 52 })).toThrow(
      /printed on paper, but the look has no paper tokens/,
    );
    expect(() =>
      topPlayRow({ ...context, tokens: RISO }, { id: 'row', width: 360, height: 52 }),
    ).not.toThrow();
  });
});
