/**
 * The header of the results card: the title, the artist and the version with the mapper are three
 * rows, one under the other from the same top. The title shrinks and then breaks into two lines at
 * most; the rows end by y 186 so that the player row under them stays where it was; the player's
 * name is made smaller to fit, never cut.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { TALL_BOX_MEASURER } from '../../../test-support/tall-box-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { CHECKED_LOOKS, ONLINE, byId, cardFrame } from './card-fixtures.ts';

const RESULTS = CARD_MANIFESTS.filter((manifest) => manifest.type === 'results');
const MEASURERS: readonly [string, TextMeasurer][] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
  ['tall font box', TALL_BOX_MEASURER],
];
/** The texts of the header: where they are drawn is where its foot is. */
const HEADER_TEXTS = ['title', 'artist', 'version', 'mapped-by', 'creator'];
const LATIN_80 = 'Lorem Ipsum Dolor Sit Amet Consectetur Adipiscing Elit Sed Do Eiusmod Tempor Inc';
const CJK_80 = [
  ...'長い曲名のテストとしてとても長い日本語の文章をここに書いてみましたがまだ終わりません、これは八十文字になるまで続きます。続けます。続けます',
]
  .slice(0, 80)
  .join('');

function dataWith(names: Partial<SceneData['beatmap']>, player?: string): SceneData {
  return {
    ...ONLINE,
    beatmap: { ...ONLINE.beatmap, ...names },
    ...(player === undefined ? {} : { player: { ...ONLINE.player, name: player } }),
  };
}

function draw(index: number, data: SceneData, measurer: TextMeasurer): FrameNode[] {
  const manifest = RESULTS[index]!;
  const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
  return cardFrame(manifest, data, {}, manifest.scene!.settle!, theme, measurer);
}

const text = (frame: FrameNode[], id: string): TextFrame => byId(frame, id)!.node as TextFrame;

describe('the header of the results card', () => {
  RESULTS.forEach((manifest, index) => {
    for (const [measurerName, measurer] of MEASURERS) {
      const where = `${manifest.id} (${measurerName})`;

      it(`${where}: is the title, the artist and the version with the mapper, one under the other`, () => {
        const frame = draw(index, ONLINE, measurer);
        const top = byId(frame, 'title')!;
        const artist = byId(frame, 'artist')!;
        const version = byId(frame, 'version')!;
        // Three rows: the title, then the artist, then the third row; the version is not on the
        // title's row and the mapper stands on the version's baseline.
        expect(top.y).toBeLessThan(artist.y);
        expect(artist.y).toBeLessThan(version.y);
        expect(top.x).toBe(80);
        expect(artist.x).toBe(80);
        expect(version.x).toBe(80);
        expect(text(frame, 'artist').text).toBe(ONLINE.beatmap.artist);
        expect(text(frame, 'version').text).toBe(`[${ONLINE.beatmap.version}]`);
        expect(text(frame, 'creator').text).toBe(ONLINE.beatmap.creator);
        expect(byId(frame, 'mapped-by')!.y).toBe(version.y);
        expect(byId(frame, 'creator')!.y).toBe(version.y);
        // The header starts at y 38 whatever the title does.
        expect(byId(frame, 'head')!.y).toBe(38);
        expect(top.y).toBe(38);
        // A title that fits is one line, whole, at its size.
        expect(text(frame, 'title').lines).toHaveLength(1);
        expect(text(frame, 'title').shrink).toBe(1);
      });

      for (const [what, title] of [
        ['Latin 80', LATIN_80],
        ['Japanese 80', CJK_80],
        ['wide 80', 'W'.repeat(80)],
      ] as const) {
        it(`${where}: a ${what} title is two lines at most, not below 0.7, and ends by y 186`, () => {
          const frame = draw(index, dataWith({ title }), measurer);
          const shown = text(frame, 'title');
          expect(shown.lines.length).toBeLessThanOrEqual(2);
          expect(shown.shrink).toBeGreaterThanOrEqual(0.7 - 1e-9);
          if (shown.text !== title) {
            expect(shown.text).toMatch(/…$/);
            expect(title.startsWith(shown.text.slice(0, -1))).toBe(true);
          }
          // Japanese is as wide as it gets: two lines at 0.7 do not hold 80 of it.
          if (what === 'Japanese 80' && measurerName === 'pessimistic') {
            expect(shown.text).toMatch(/…$/);
          }
          // The foot of the header as drawn: the lowest edge of the boxes of its texts (not of the
          // struts that hold them), not past y 186; the player row is below.
          const { texts } = checkTextBoxes(frame, RESULTS[index]!.box);
          const feet = texts.filter((box) => HEADER_TEXTS.includes(box.id ?? ''));
          expect(feet.length).toBeGreaterThanOrEqual(4);
          // The tall font box is above the fonts of the cards, and the foot is one of the real-font
          // checks (`e2e/look-checks.e2e.ts`).
          if (measurerName !== 'tall font box') {
            expect(Math.max(...feet.map((box) => box.y1))).toBeLessThanOrEqual(186);
          }
          expect(byId(frame, 'player-row')!.y).toBe(200);
        });
      }

      if (measurerName !== 'fixed-width') {
        it(`${where}: an 80-character title of wide letters reaches its two lines, at 0.7 or more`, () => {
          // Two lines at the floor need the font's box for the first line (1.35 of the size here,
          // 1.0 in the fixed-width measurer): a height that is too low would leave one line.
          const shown = text(draw(index, dataWith({ title: 'W'.repeat(80) }), measurer), 'title');
          expect(shown.lines).toHaveLength(2);
          expect(shown.shrink).toBeGreaterThanOrEqual(0.7 - 1e-9);
        });
      }

      it(`${where}: a title of 40 characters breaks into two lines when one will not do`, () => {
        const frame = draw(index, dataWith({ title: LATIN_80.slice(0, 40).trim() }), measurer);
        const shown = text(frame, 'title');
        expect(shown.text).toBe(LATIN_80.slice(0, 40).trim());
        if (measurerName === 'pessimistic') {
          expect(shown.lines.length).toBeGreaterThanOrEqual(2);
          expect(shown.shrink).toBeLessThan(1);
        }
      });

      it(`${where}: two lines push the artist and the version row down by what they add`, () => {
        const one = draw(index, ONLINE, measurer);
        const two = draw(index, dataWith({ title: LATIN_80 }), measurer);
        expect(byId(two, 'artist')!.y).toBeGreaterThan(byId(one, 'artist')!.y);
        expect(byId(two, 'version')!.y - byId(two, 'artist')!.y).toBeCloseTo(
          byId(one, 'version')!.y - byId(one, 'artist')!.y,
          6,
        );
        // The title is at the same place: the header hangs from its top.
        expect(byId(two, 'title')!.y).toBe(byId(one, 'title')!.y);
      });

      it(`${where}: the version of 80 characters is cut, the mapper's name is made smaller and not cut, on one baseline`, () => {
        const mapper = [...LATIN_80].slice(0, 15).join('');
        const frame = draw(index, dataWith({ version: LATIN_80, creator: mapper }), measurer);
        expect(text(frame, 'version').text).toMatch(/…$/);
        expect(text(frame, 'creator').text).toBe(mapper);
        const ys = ['version', 'mapped-by', 'creator'].map((id) => byId(frame, id)!.y);
        expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.5);
        const end = byId(frame, 'creator')!.x + text(frame, 'creator').textWidth;
        expect(end - byId(frame, 'version')!.x).toBeLessThanOrEqual(860 + 0.5);
      });

      it(`${where}: a player name over 560 px is made smaller in both directions, not cut`, () => {
        const name = 'W'.repeat(40);
        const frame = draw(index, dataWith({}, name), measurer);
        const shown = text(frame, 'player-name');
        expect(shown.text).toBe(name);
        expect(shown.shrink).toBeLessThan(1);
        expect(shown.shrinkBoth).toBe(true);
        expect(shown.textWidth).toBeLessThanOrEqual(560 + 1e-6);
        // The normal name is as before.
        const plain = text(draw(index, ONLINE, measurer), 'player-name');
        expect(plain.shrink).toBe(1);
        expect(plain.size).toBe(44);
      });
    }
  });
});
