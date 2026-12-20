/**
 * The banner of the beatmap card follows its title: a title that fits one line leaves the card
 * as it was, a longer one shrinks and then breaks into up to three lines, the banner grows with
 * them, the panel stays under it and the card stays in the middle of the frame, and what stands on
 * the banner apart from the titles stays in the middle of it.
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { TALL_BOX_MEASURER } from '../../../test-support/tall-box-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { CHECKED_LOOKS, ONLINE, byId, cardFrame, placed } from './card-fixtures.ts';
import type { Placed } from './card-fixtures.ts';

const BEATMAP_CARDS = CARD_MANIFESTS.filter((manifest) => manifest.type === 'beatmapCard');

/** A title of the 80 characters osu! allows, and as wide as Latin text gets. */
const LATIN_80 = 'Lorem Ipsum Dolor Sit Amet Consectetur Adipiscing Elit Sed Do Eiusmod Tempor Inc';
const LATIN_40 = LATIN_80.slice(0, 40).trim();
const CJK_80 = [
  ...'長い曲名のテストとしてとても長い日本語の文章をここに書いてみましたがまだ終わりません、これは八十文字になるまで続きます。続けます。続けます',
]
  .slice(0, 80)
  .join('');
const WIDE_80 = 'W'.repeat(80);
/** The longest name osu! allows (15 characters), as wide as Japanese gets. */
const CJK_NAME = [...CJK_80].slice(0, 15).join('');

const MEASURERS: readonly [string, TextMeasurer][] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
  ['tall font box', TALL_BOX_MEASURER],
];

/** The sample beatmap with these names. */
function dataWith(names: {
  title?: string;
  artist?: string;
  version?: string;
  creator?: string;
}): SceneData {
  return { ...ONLINE, beatmap: { ...ONLINE.beatmap, ...names } };
}

interface Drawn {
  readonly frame: FrameNode[];
  readonly title: TextFrame;
  /** The banner's top and height, and the panel's top and height, in the frame. */
  readonly banner: { readonly y: number; readonly height: number };
  readonly panel: { readonly y: number; readonly height: number };
}

function draw(
  index: number,
  data: SceneData,
  measurer: TextMeasurer = MEASURER,
  time?: number,
  options: Record<string, boolean | string> = {},
): Drawn {
  const manifest = BEATMAP_CARDS[index]!;
  const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
  const frame = cardFrame(
    manifest,
    data,
    options,
    time ?? manifest.scene!.settle!,
    theme,
    measurer,
  );
  const base = byId(frame, 'banner-base')!;
  const panel = byId(frame, 'panel-clip')!;
  return {
    frame,
    title: byId(frame, 'title')!.node as TextFrame,
    banner: { y: base.y, height: base.node.height },
    panel: { y: panel.y, height: panel.node.height },
  };
}

/** Where a node is drawn: its place in the frame, moved by its own translate. */
function drawnY(entry: Placed): number {
  return entry.y + (entry.node.translate?.[1] ?? 0);
}

/** The first text with this id. */
function textOf(frame: FrameNode[], id: string): TextFrame {
  return byId(frame, id)!.node as TextFrame;
}

/** The baseline of a text drawn at `entry` (all the texts of the mapper's row are set by it). */
function baselineOf(entry: Placed): number {
  const text = entry.node as TextFrame;
  expect(text.valign).toBe('baseline');
  return entry.y;
}

/**
 * What the card drew before the banner followed its title, at the moment it is settled, with the
 * fixed-width measurer: where its parts stand for a title of one line, in every look (`y` is
 * where the node is drawn; a banner's rule is moved by its translate).
 */
const ONE_LINE: Record<string, Record<string, readonly [x: number, y: number, height?: number]>> = {
  arc: {
    'banner-base': [300, 212, 206],
    'banner-rule': [300, 413],
    'thumb-base': [328, 239],
    title: [612, 238],
    artist: [612, 316],
    version: [612, 386],
    'mapped-by': [848, 386],
    creator: [986, 386],
    'stars-text': [1562, 252],
    'ranked-text': [1395, 370],
    'panel-plate': [300, 418, 450],
    'bars-row-strut': [300, 452],
  },
  block: {
    'banner-base': [300, 212, 206],
    'thumb-base': [328, 239],
    title: [612, 238],
    artist: [612, 316],
    version: [612, 384],
    'mapped-by': [846, 384],
    creator: [982, 384],
    'stars-text': [1562, 252],
    'ranked-text': [1352.12, 370],
    'panel-plate': [300, 418, 450],
    'bars-row-strut': [300, 452],
  },
  hairline: {
    'banner-base': [300, 219, 206],
    'banner-rule': [300, 205],
    'thumb-base': [328, 246],
    title: [612, 245],
    artist: [612, 323],
    version: [612, 393],
    'mapped-by': [846, 393],
    creator: [982, 393],
    'rating-number': [1346, 259],
    'ranked-text': [1322.2, 377],
    'panel-line': [300, 875],
    'bars-row-strut': [300, 459],
  },
  arcade: {
    'banner-base': [300, 212, 206],
    'banner-rule': [300, 410],
    'thumb-base': [328, 239],
    title: [612, 238],
    artist: [612, 316],
    version: [612, 386],
    'mapped-by': [850.24, 386],
    creator: [990.49, 386],
    'stars-text': [1562, 252],
    'ranked-text': [1377.8, 370],
    'panel-plate': [300, 418, 418],
    'bars-row-strut': [300, 452],
  },
  riso: {
    'banner-base': [300, 213, 206],
    'thumb-base': [322, 231, 164],
    title: [612, 239],
    artist: [612, 317],
    version: [612, 387],
    'mapped-by': [846, 387],
    creator: [987.66, 387],
    'stars-text': [1562, 253],
    'ranked-text': [1338.98, 371],
    'panel-plate': [300, 419, 458],
    'bars-row-strut': [300, 453],
  },
  visor: {
    'banner-base': [300, 212, 206],
    'thumb-base': [328, 239, 152],
    title: [612, 238],
    artist: [612, 316],
    version: [612, 386],
    'mapped-by': [846, 386],
    creator: [982, 386],
    'rating-number': [1380, 258],
    'ranked-text': [1337.16, 370],
    panel: [300, 418, 450],
    'bars-row-strut': [300, 452],
  },
  facet: {
    'banner-base': [300, 212, 206],
    'thumb-base': [328, 239, 152],
    title: [612, 238],
    artist: [612, 316],
    version: [612, 386],
    'mapped-by': [846, 386],
    creator: [982, 386],
    'rating-number': [1386, 304],
    'ranked-text': [1359.6, 370],
    'panel-plate': [300, 418],
    'bars-row-strut': [300, 452],
  },
};

describe('the beatmap card with a title of one line', () => {
  BEATMAP_CARDS.forEach((manifest, index) => {
    const look = manifest.id.slice(manifest.id.lastIndexOf('.') + 1);
    it(`${manifest.id}: stands where it stood, in a banner 206 px high, with Show mods off`, () => {
      const { frame } = draw(index, ONLINE, MEASURER, undefined, { showMods: false });
      const expected = ONE_LINE[look]!;
      for (const [id, [x, y, height]] of Object.entries(expected)) {
        const found = byId(frame, id);
        expect(found, id).toBeDefined();
        // Whole pixels at most are lost to the tree being laid out in other boxes.
        expect(found!.x, `${id} x`).toBeCloseTo(x, 1);
        // A rule's rest is a share of the height with a translate; its place is the sum.
        expect(drawnY(found!), `${id} y`).toBeCloseTo(y, 1);
        if (height !== undefined) expect(found!.node.height, `${id} height`).toBeCloseTo(height, 1);
      }
      // The texts of a title that fits are one line, whole, at their size.
      const title = textOf(frame, 'title');
      expect(title.text).toBe(ONLINE.beatmap.title);
      expect(title.shrink).toBe(1);
      expect(title.lines).toHaveLength(1);
    });
  });
});

describe('the title of the beatmap card', () => {
  BEATMAP_CARDS.forEach((manifest, index) => {
    for (const [measurerName, measurer] of MEASURERS) {
      const where = `${manifest.id} (${measurerName})`;

      it(`${where}: a title of 40 characters is two or three lines, not below 0.6, not cut`, () => {
        const { title } = draw(index, dataWith({ title: LATIN_40 }), measurer);
        expect(title.text).toBe(LATIN_40);
        expect(title.lines.length).toBeGreaterThanOrEqual(2);
        expect(title.lines.length).toBeLessThanOrEqual(3);
        expect(title.shrink).toBeGreaterThanOrEqual(0.6 - 1e-9);
        expect(title.shrink).toBeLessThan(1);
      });

      for (const [what, text] of [
        ['Latin', LATIN_80],
        ['Japanese', CJK_80],
        ['wide', WIDE_80],
      ] as const) {
        it(`${where}: a ${what} title of 80 characters is three lines at most, not below 0.6`, () => {
          const { title } = draw(index, dataWith({ title: text }), measurer);
          expect(title.lines.length).toBeLessThanOrEqual(3);
          expect(title.shrink).toBeGreaterThanOrEqual(0.6 - 1e-9);
          // Whole, or cut at the end of the third line with an ellipsis. The wide measurer
          // cannot fit 80 characters in three lines at 0.6, so it cuts; the fixed one can.
          if (measurerName !== 'fixed-width') expect(title.text).toMatch(/…$/);
          if (title.text !== text) {
            expect(title.text).toMatch(/…$/);
            expect(text.startsWith(title.text.slice(0, -1))).toBe(true);
          }
          // Not cut sooner than it has to be: all three lines are used.
          expect(title.lines).toHaveLength(3);
        });
      }

      it(`${where}: the banner is as high as its titles with 22 px above and below them`, () => {
        for (const text of [LATIN_40, LATIN_80]) {
          // Without the chips, whose column may make the banner higher than its titles do.
          const { frame, banner, title } = draw(
            index,
            dataWith({ title: text }),
            measurer,
            undefined,
            {
              showMods: false,
            },
          );
          expect(banner.height).toBeGreaterThan(206);
          const header = byId(frame, 'titles')!;
          // 22 px above the box of the titles, and 22 px under the last row of it.
          expect(header.y - banner.y).toBeCloseTo(22, 3);
          const last = byId(frame, 'mapper-slot-strut')!;
          const below = banner.y + banner.height - (last.y + last.node.height);
          if (measurerName === 'tall font box') {
            // The mapper's text is taller than its row here: it hangs a little under it and the
            // banner holds it.
            expect(below).toBeGreaterThanOrEqual(22);
            expect(below).toBeLessThan(22 + 4);
          } else {
            expect(below).toBeCloseTo(22, 3);
          }
          // The title stands at the top of the box (4 px under the banner's padding), as one line does.
          expect(byId(frame, 'title')!.y - header.y).toBeCloseTo(4, 3);
          expect(title.lines.length).toBeGreaterThanOrEqual(2);
        }
      });

      it(`${where}: the panel follows the banner and the card stays in the middle`, () => {
        for (const text of [LATIN_40, LATIN_80, ONLINE.beatmap.title]) {
          const { frame, banner, panel } = draw(index, dataWith({ title: text }), measurer);
          // The first row of the panel is 34 px under the panel's top, which is the banner's foot.
          const row = byId(frame, 'bars-row-strut')!;
          expect(row.y - 34).toBeCloseTo(banner.y + banner.height, 3);
          expect(panel.y).toBeCloseTo(banner.y + banner.height, 3);
          // What the card is centred on: from the banner's top (or the line above it) to the
          // panel's foot. The card is in the middle of the 1080 px frame within a pixel.
          const look = CHECKED_LOOKS.find((entry) => manifest.id.endsWith(`.${entry.tokens.id}`))!;
          // The paper frame of a paper look stands 10 px above the banner.
          const top =
            banner.y -
            (look.tokens.banner.kind === 'lines'
              ? 14
              : look.tokens.paper.kind === 'paper'
                ? 10
                : 0);
          const bottom = panel.y + panel.height;
          expect(Math.abs((top + bottom) / 2 - 540), text).toBeLessThanOrEqual(1);
        }
      });

      it(`${where}: the thumbnail, the stars and the ranked status stay in the middle of the banner`, () => {
        const one = draw(index, ONLINE, measurer);
        const tall = draw(index, dataWith({ title: LATIN_80 }), measurer);
        const grown = tall.banner.height - one.banner.height;
        expect(grown).toBeGreaterThan(0);
        const stars = byId(one.frame, 'stars-text') === undefined ? 'rating-number' : 'stars-text';
        for (const id of ['thumb-base', stars, 'ranked-text']) {
          const before = byId(one.frame, id)!.y - one.banner.y;
          const after = byId(tall.frame, id)!.y - tall.banner.y;
          // Half of what the banner grew: the middle of a banner is that much lower. A pixel for
          // the floats of the layout.
          expect(after - before, id).toBeCloseTo(grown / 2, 0);
        }
      });
    }
  });
});

describe('the mapper row of the beatmap card', () => {
  BEATMAP_CARDS.forEach((manifest, index) => {
    for (const [measurerName, measurer] of MEASURERS) {
      const where = `${manifest.id} (${measurerName})`;

      it(`${where}: a name of 15 characters is made smaller, not cut; a version of 80 is cut; one baseline`, () => {
        const { frame } = draw(index, dataWith({ creator: CJK_NAME, version: LATIN_80 }), measurer);
        const creator = textOf(frame, 'creator');
        expect(creator.text).toBe(CJK_NAME);
        // The fixed-width measurer is too narrow for 15 characters to need it.
        if (measurerName === 'pessimistic') {
          expect(creator.shrink).toBeLessThan(1);
          // Smaller in height as much as in width: one ratio.
          expect(creator.shrinkBoth).toBe(true);
        }
        const version = textOf(frame, 'version');
        expect(version.text).toMatch(/…$/);
        const row = ['version', 'mapped-by', 'creator'].map((id) => baselineOf(byId(frame, id)!));
        expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(0.5);
        // The three fit the 645 px of the row.
        const ends = ['version', 'mapped-by', 'creator'].map((id) => {
          const entry = byId(frame, id)!;
          return entry.x + (entry.node as TextFrame).textWidth;
        });
        expect(Math.max(...ends) - byId(frame, 'version')!.x).toBeLessThanOrEqual(645 + 0.5);
      });
    }
  });
});

describe('the entrances of the beatmap card on a banner that grew', () => {
  BEATMAP_CARDS.forEach((manifest, index) => {
    it(`${manifest.id}: are a function of the card's time, in any order`, () => {
      const data = dataWith({ title: LATIN_80 });
      const times = [0, 120, 300, 560, 900, 2150];
      const forward = times.map((time) => placed(draw(index, data, MEASURER, time).frame));
      const backward = [...times]
        .reverse()
        .map((time) => placed(draw(index, data, MEASURER, time).frame))
        .reverse();
      expect(JSON.stringify(forward)).toBe(JSON.stringify(backward));
      // The banner's box is its final height from the first moment; what grows is the wipe.
      const heights = times.map((time) => draw(index, data, MEASURER, time).banner.height);
      expect(new Set(heights.map((height) => height.toFixed(6))).size).toBe(1);
      const widths = times.map((time) => {
        const frame = draw(index, data, MEASURER, time).frame;
        return (byId(frame, 'banner')!.node as GroupFrame).width;
      });
      expect(widths[0]).toBe(0);
      expect(widths[3]).toBeCloseTo(1320, 3);
      for (let at = 1; at < widths.length; at++) {
        expect(widths[at]!).toBeGreaterThanOrEqual(widths[at - 1]!);
      }
      // The panel unfolds from the banner's foot to its full height.
      const unfold = times.map((time) => draw(index, data, MEASURER, time).panel.height);
      expect(unfold[0]).toBe(0);
      expect(unfold.at(-1)!).toBeGreaterThan(0);
    });
  });
});
