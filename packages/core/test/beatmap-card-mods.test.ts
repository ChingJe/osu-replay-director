/**
 * The mod chips on the beatmap card, in the column right of the titles: the star rating, the
 * chips under it and the website's status under them. In every look and under each measurer: the
 * column runs into no text of the titles or of itself, the banner is as high as the column with
 * its padding, a status or chips that are not drawn leave no gap, and with `Show mods` off the
 * card is the one drawn before the option (its digest is pinned in a snapshot file).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextBox } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { TALL_BOX_MEASURER } from '../../../test-support/tall-box-measurer.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { CHECKED_LOOKS, OFFLINE, ONLINE, byId, cardFrame, placed } from './card-fixtures.ts';
import type { GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const BEATMAP_CARDS = CARD_MANIFESTS.filter((manifest) => manifest.type === 'beatmapCard');

const MEASURERS: readonly [string, TextMeasurer][] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
  ['tall font box', TALL_BOX_MEASURER],
];

const LATIN_80 = 'Lorem Ipsum Dolor Sit Amet Consectetur Adipiscing Elit Sed Do Eiusmod Tempor Inc';
/** The longest name osu! allows (15 characters), as wide as Japanese gets. */
const LONG_NAME = 'ＷＷＷＷＷＷＷＷＷＷＷＷＷＷＷ';

const mods = (...acronyms: string[]) => acronyms.map((acronym) => ({ acronym }));

function dataWith(
  beatmap: Partial<SceneData['beatmap']>,
  list: { acronym: string }[] = mods('HD', 'HR', 'DT', 'FL'),
): SceneData {
  return {
    ...ONLINE,
    beatmap: { ...ONLINE.beatmap, ...beatmap },
    play: { ...ONLINE.play, mods: list },
  } as SceneData;
}

/** A skin that has an icon for every mod. */
const SKIN: ModIconLookup = (acronym) => ({ image: modIconRef('skin:a', acronym), aspect: 1.2 });

const CASES: readonly [string, SceneData][] = [
  ['a title of three lines, four mods and the status', dataWith({ title: LATIN_80 })],
  [
    'a title of one line, the status and a long mapper name',
    dataWith({ creator: LONG_NAME } as never),
  ],
  ['a play with no mods', dataWith({}, [])],
];

const TITLE_IDS = new Set(['title', 'artist', 'version', 'mapped-by', 'creator']);
const COLUMN = (id: string | null): boolean =>
  id !== null && (id.startsWith('beatmap-mods') || id === 'ranked-text');
const STARS = (id: string | null): boolean => id === 'stars-text' || id === 'rating-number';

/** Whether two texts overlap by more than a hair, each box cut by 15 % of its height top and bottom. */
function overlap(a: TextBox, b: TextBox): boolean {
  const cut = (box: TextBox): [number, number] => {
    const inset = (box.y1 - box.y0) * 0.15;
    return [box.y0 + inset, box.y1 - inset];
  };
  const [ay0, ay1] = cut(a);
  const [by0, by1] = cut(b);
  return a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && ay0 < by1 - 0.5 && by0 < ay1 - 0.5;
}

/**
 * Where the lowest thing the rating draws ends: a plate, a rectangle or polygon of its chip or
 * line, or the box of a text.
 */
function starsBottom(frame: ReturnType<typeof cardFrame>): number {
  const stars = byId(frame, 'stars')!;
  let bottom = stars.y;
  for (const entry of placed((stars.node as GroupFrame).children, stars.x, stars.y)) {
    const node = entry.node;
    if (node.type === 'text') {
      // A text centred on a chip is inside it; the chip is what counts.
      if (node.plate !== undefined) {
        bottom = Math.max(bottom, entry.y + node.plate.y + node.plate.height);
      } else if (node.valign === 'top') {
        bottom = Math.max(bottom, entry.y + node.ascent + node.descent);
      }
    } else if (node.type === 'rect') {
      bottom = Math.max(bottom, entry.y + node.height);
    } else if (node.type === 'polygon') {
      // A corner bracket is an open line drawn inward from the corner it stands at.
      bottom = Math.max(
        bottom,
        node.closed ? entry.y + Math.max(...node.points.filter((_, at) => at % 2 === 1)) : entry.y,
      );
    }
  }
  return bottom;
}

describe.each(BEATMAP_CARDS)('$id with mod chips', (manifest) => {
  const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
  const at = manifest.scene!.settle!;

  for (const [measuring, measurer] of MEASURERS) {
    for (const [name, data] of CASES) {
      it(`(${measuring}) ${name}: the column runs into no text and the banner holds it`, () => {
        const frame = cardFrame(manifest, data, {}, at, theme, measurer);
        const report = checkTextBoxes(frame, manifest.box, measurer, theme.fonts);
        const column: TextBox[] = [...report.texts].filter(
          (text) => COLUMN(text.id) || STARS(text.id),
        );
        expect(column.filter((text) => COLUMN(text.id)).length).toBeGreaterThan(0);
        const found = report.violations.filter(
          (violation) =>
            COLUMN(violation.a.split(' ')[0]!) || COLUMN(violation.b?.split(' ')[0] ?? null),
        );
        expect(found).toEqual([]);
        // The texts of the titles stand clear of the column.
        for (const title of report.texts.filter((text) => TITLE_IDS.has(text.id ?? ''))) {
          for (const other of column) {
            expect(overlap(title, other), `${title.id} and ${other.id}`).toBe(false);
          }
        }
        // The chips are under the stars and the status under the chips.
        const stars = report.texts.find((text) => STARS(text.id))!;
        const chips = report.texts.filter((text) => text.id === 'beatmap-mods-text');
        const status = report.texts.find((text) => text.id === 'ranked-text')!;
        expect(chips.length).toBe(data.play.mods.length === 0 ? 1 : data.play.mods.length);
        for (const chip of chips) {
          expect(overlap(stars, chip), 'the stars and a chip').toBe(false);
          expect(chip.y0 + chip.y1, 'a chip is under the stars').toBeGreaterThan(
            stars.y0 + stars.y1,
          );
          expect(status.y0 + status.y1, 'the status is under a chip').toBeGreaterThan(
            chip.y0 + chip.y1,
          );
        }
        // The chips start under what the rating draws: its plate, polygons and text.
        const row = byId(frame, 'mods-row')!;
        expect(row.y, 'the chips start under the rating').toBeGreaterThanOrEqual(
          starsBottom(frame) - 0.5,
        );
        // The column is in the banner with 22 px above and below it.
        const base = byId(frame, 'banner-base')!;
        expect(stars.y0 - base.y).toBeGreaterThanOrEqual(22 - 0.5);
        expect(base.y + base.node.height - status.y1).toBeGreaterThanOrEqual(22 - 0.5);
      });
    }
  }

  it('draws a chip for NM on a play with no mods', () => {
    const frame = cardFrame(manifest, dataWith({}, []), {}, at, theme);
    const texts = checkTextBoxes(frame, manifest.box, MEASURER, theme.fonts).texts;
    expect(
      texts.filter((text) => text.id === 'beatmap-mods-text').map((text) => text.text),
    ).toEqual(['NM']);
  });

  it('draws no chip with Show mods off, and the status stands where it stood', () => {
    const data = dataWith({}, mods('HD'));
    const textsOf = (options: Record<string, boolean>) =>
      checkTextBoxes(cardFrame(manifest, data, options, at, theme), manifest.box).texts;
    expect(textsOf({}).some((text) => text.id === 'beatmap-mods-text')).toBe(true);
    expect(textsOf({ showMods: false }).some((text) => text.id === 'beatmap-mods-text')).toBe(
      false,
    );
    const gap = (list: readonly TextBox[]) =>
      list.find((text) => text.id === 'ranked-text')!.y0 - list.find((text) => STARS(text.id))!.y1;
    expect(gap(textsOf({ showMods: false }))).toBeLessThan(gap(textsOf({})));
  });

  it('draws the chips and no status row when the website knows nothing of the beatmap', () => {
    const data = { ...OFFLINE, play: { ...OFFLINE.play, mods: mods('HD') } } as SceneData;
    const frame = cardFrame(manifest, data, {}, at, theme);
    const texts = checkTextBoxes(frame, manifest.box, MEASURER, theme.fonts).texts;
    expect(texts.some((text) => text.id === 'ranked-text')).toBe(false);
    expect(texts.filter((text) => text.id === 'beatmap-mods-text').map((t) => t.text)).toEqual([
      'HD',
    ]);
  });

  it('draws the icons of the skin in the chips’ place, in a row no wider than the chips’', () => {
    const frame = cardFrame(manifest, dataWith({}), {}, at, theme, undefined, SKIN);
    const icons = JSON.stringify(frame).match(/"id":"beatmap-mods-icon"/g) ?? [];
    expect(icons.length).toBe(4);
  });
});

describe('the beatmap cards with Show mods off', () => {
  for (const manifest of BEATMAP_CARDS) {
    it(`${manifest.id} draws as it did before the option`, async () => {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      const lines = statesOf(manifest).flatMap((state) =>
        MEASURERS.map(([measuring, measurer]) => {
          const time = timeOf(state, manifest);
          const frame = cardFrame(
            manifest,
            state.data,
            { ...state.options, showMods: false },
            time,
            theme,
            measurer,
          );
          const digest = createHash('sha256')
            .update(JSON.stringify(frame))
            .digest('hex')
            .slice(0, 16);
          return `${state.name} | ${measuring} | ${digest}`;
        }),
      );
      await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(
        `__snapshots__/show-mods-off/${manifest.id.replace('builtin:', '')}.txt`,
      );
    });
  }
});
