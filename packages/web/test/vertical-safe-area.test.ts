import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, BUILTIN_PACKS, BUILTIN_THEMES } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { reachIntoCovered } from '../../../test-support/covered-by-platforms.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextBox } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { lookCases } from '../../core/test/look-cases.ts';
import { PACK_STATES, appliesTo, frameIn, withinRange } from '../../core/test/set-pack-states.ts';
import { MEASURER } from '../../core/test/style-pack-run-fixtures.ts';
import { savedElementClips } from '../../core/src/edit/preset-tracks.ts';
import type { LookId } from '../../core/src/theme/looks.ts';
import { shapeBounds } from '../../core/src/style-folders/shape-bounds.ts';
import { themeIdOfLook } from '../../core/src/theme/looks.ts';

/** Where the texts stay, from left to right: a tall phone cuts off the sides of the video. */
const SIDES_OVER_PLAYFIELD = { x0: 72, x1: 1008 } as const;
/** The buttons of the platforms are at the right of the rest. */
const LEFT_OF_BUTTONS = { x0: 200, x1: 880 } as const;
const CARDS = { x0: 192, x1: 880 } as const;
const COUNTS_COLUMN = { x0: 72, x1: 176 } as const;
/** The buttons stand over the names of the keys, which are there on purpose. */
const KEYS_COLUMN = { x0: 904, x1: 1008 } as const;
const PLAYFIELD_TOP = 467;
const CLEAR_OF_PLATFORMS = { y0: 230, y1: 1590 } as const;
/** Two plays are as large as they can be, and take what is under the buttons and titles of a platform too. */
const TWO_PLAYS = { y0: 131, y1: 1738 } as const;
/** The styles of two plays that stand where a platform's titles are: the song and the name of a player. */
const UNDER_TITLES = /:(?:mapInfo|playerInfo)\.[a-z]+-pair-vertical$/u;

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const VERTICAL = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
  (manifest) => manifest.orientation === 'vertical',
);
const CASES = lookCases();
const PRESETS = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');
const themeOf = (id: string) =>
  BUILTIN_THEMES[themeIdOfLook(/[.:]([a-z]+)(?:-pair)?-vertical$/u.exec(id)![1] as LookId)];

/** `box` of something `width` px wide drawn in `rect`. */
const placedIn = (rect: LayoutRect, width: number, box: Box): Box => {
  const scale = rect.width / width;
  return {
    x0: rect.x + box.x0 * scale,
    y0: rect.y + box.y0 * scale,
    x1: rect.x + box.x1 * scale,
    y1: rect.y + box.y1 * scale,
  };
};
/** The height a font gives its lines is more than its letters take. */
const FONT_INSET = 0.15;
const lettersOf = (text: TextBox): Box => {
  const inset = (text.y1 - text.y0) * FONT_INSET;
  return { ...text, ...(text.glyphs ?? { y0: text.y0 + inset, y1: text.y1 - inset }) };
};
const round = ({ x0, y0, x1, y1 }: Box): string =>
  `${[x0, x1].map(Math.round).join('–')}, ${[y0, y1].map(Math.round).join('–')}`;

describe.each(VERTICAL.map((manifest) => [manifest.id, manifest] as const))(
  'the texts of %s',
  (id, manifest) => {
    const { box, place } = manifest;
    const rect = { x: place.x, y: place.y, ...box };
    const cases = CASES.filter(({ pack }) => pack === id);

    const ofTwoPlays = manifest.type === 'comparison' || id.endsWith('-pair-vertical');
    const mayBeCovered = manifest.type === 'keys' || UNDER_TITLES.test(id);
    const range = ofTwoPlays ? 'are in the range of two plays, y 131 to 1738' : 'are in range';
    const name = `${range}${mayBeCovered ? '' : ', where no platform covers them'}`;

    it(name, () => {
      const outside: string[] = [];
      const covered: string[] = [];
      const isOver = rect.y + rect.height <= PLAYFIELD_TOP;
      const column =
        { keys: KEYS_COLUMN, judgements: COUNTS_COLUMN }[manifest.type as string] ??
        LEFT_OF_BUTTONS;
      const element = isOver ? SIDES_OVER_PLAYFIELD : column;
      const limits = {
        ...(manifest.scene === undefined ? element : CARDS),
        ...(ofTwoPlays ? TWO_PLAYS : CLEAR_OF_PLATFORMS),
      };
      for (const [measured, measurer] of [
        ['fixed-width', MEASURER],
        ['pessimistic', PESSIMISTIC_MEASURER],
        ['real', fontMeasurer(themeOf(id).fonts)],
      ] as const) {
        for (const entry of cases) {
          for (const moment of entry.moments) {
            for (const text of checkTextBoxes(entry.frame(measurer, moment), box, measurer).texts) {
              const at = placedIn(rect, box.width, lettersOf(text));
              const where = `${text.id} "${text.text}" at ${round(at)} (${entry.where}, ${measured})`;
              if (reachIntoCovered(at) > 0) covered.push(where);
              if (
                at.x0 < limits.x0 ||
                at.y0 < limits.y0 ||
                at.x1 > limits.x1 ||
                at.y1 > limits.y1
              ) {
                outside.push(where);
              }
            }
          }
        }
      }
      expect(cases.length).toBeGreaterThan(0);
      expect(new Set(outside)).toEqual(new Set());
      if (!mayBeCovered) expect(new Set(covered)).toEqual(new Set());
    });
  },
);

describe.each(PRESETS.map((preset) => [preset.name, preset] as const))(
  'the layout preset %s',
  (_, preset) => {
    it('is as wide over the playfield as its look has it', () => {
      const sides =
        preset.id === 'builtin:block-vertical' ? { x0: 0, x1: 1080 } : SIDES_OVER_PLAYFIELD;
      const over = savedElementClips(preset.parts.tracks).flatMap(({ styleId, transform }) => {
        const manifest = VERTICAL.find(({ id }) => id === styleId);
        const rect = transform.rect ?? (manifest && { ...manifest.place, ...manifest.box });
        return rect && rect.y + rect.height <= PLAYFIELD_TOP ? [rect] : [];
      });
      expect(over).toHaveLength(3);
      expect(Math.abs(Math.min(...over.map(({ x }) => x)) - sides.x0)).toBeLessThanOrEqual(12);
      expect(
        Math.abs(Math.max(...over.map(({ x, width }) => x + width)) - sides.x1),
      ).toBeLessThanOrEqual(12);
    });

    it('draws nothing of one element over a text of another', () => {
      const theme = themeOf(preset.id);
      const measurer = fontMeasurer(theme.fonts);
      const elements = savedElementClips(preset.parts.tracks)
        .filter(({ type }) => type !== 'skip' && type !== 'countdown')
        .map(({ type, styleId, options, transform }) => {
          const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === styleId)!;
          const { box, place } = manifest;
          const rect = transform.rect ?? { x: place.x, y: place.y, ...box };
          const texts = new Map<string, Box>();
          const shapes = new Map<string, Box>();
          for (const state of PACK_STATES.filter((entry) => appliesTo(manifest, entry))) {
            const { params } = withinRange(manifest, state);
            const frame = frameIn(
              manifest,
              { ...state, params: { ...params, ...options }, measurer },
              theme,
            );
            for (const text of checkTextBoxes(frame, box, measurer).texts) {
              const at = placedIn(rect, box.width, lettersOf(text));
              texts.set(`${text.id} at ${round(at)}`, at);
            }
            for (const shape of shapeBounds(frame)) {
              const at = placedIn(rect, box.width, shape);
              shapes.set(`${shape.id} at ${round(at)}`, at);
            }
          }
          return { type, texts, shapes };
        });
      const over = elements.flatMap((one) =>
        elements
          .filter((other) => other !== one)
          .flatMap((other) =>
            [...one.texts].flatMap(([text, a]) =>
              [...other.texts, ...other.shapes].flatMap(([thing, b]) =>
                a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
                  ? [`${one.type} ${text} under ${other.type} ${thing}`]
                  : [],
              ),
            ),
          ),
      );
      expect(over.slice(0, 20)).toEqual([]);
    });
  },
);
