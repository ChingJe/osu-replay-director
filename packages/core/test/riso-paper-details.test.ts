/**
 * Small details of Riso's paper drawing: the second ink of a difficulty meter has the meter's
 * corner radius, the second ink's copy of a text is ink with no shadow of its own, the dividers of
 * the hit error's count row stand on their cell's edge the same way, and the accuracy with its
 * grade stays on its paper.
 */
import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { FontId } from '../src/theme/theme.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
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
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { frameIn } from './set-pack-states.ts';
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

describe('the accuracy and the grade on paper', () => {
  const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === 'builtin:accuracy.riso')!;
  const paper = manifest.box.width - 4;

  function drawn(font: FontId, text: string, grade: string) {
    const theme = { ...RISO.theme, fonts: { ...RISO.theme.fonts, numbers: font } };
    const measurer = fontMeasurer(theme.fonts);
    const values = { 'accuracy.text': text, grade };
    const frame = frameIn(manifest, { name: 'accuracy', values, measurer }, theme);
    const { texts } = checkTextBoxes(frame, manifest.box, measurer);
    return {
      scale: find<GroupFrame>(frame, 'line')!.scaleX,
      left: Math.min(...texts.map((box) => box.x0)),
      right: Math.max(...texts.map((box) => box.x1)),
    };
  }

  it.each(FONT_IDS)('holds 100.00%% with SSH on its plate (%s)', (font) => {
    const { left, right } = drawn(font, '100.00', 'SSH');
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(paper);
  });

  it.each(FONT_IDS)('is drawn at its full size when the pair fits (%s)', (font) => {
    for (const grade of ['A', 'S', 'SH', 'SS', 'SSH']) {
      expect(drawn(font, '99.99', grade).scale).toBe(1);
    }
    expect(drawn(font, '100.00', 'SS').scale).toBe(1);
  });
});
