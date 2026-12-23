import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, BUILTIN_PACKS, BUILTIN_THEMES } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextBox } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { lookCases } from '../../core/test/look-cases.ts';
import { PACK_STATES, appliesTo, frameIn, withinRange } from '../../core/test/set-pack-states.ts';
import { MEASURER } from '../../core/test/style-pack-run-fixtures.ts';
import { savedElementClips } from '../../core/src/edit/preset-tracks.ts';
import type { LookId } from '../../core/src/theme/looks.ts';
import { shapeBounds } from '../../core/src/style-folders/shape-bounds.ts';
import { freeRect } from '../src/geometry/platform-areas.ts';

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
const themeOf = (id: string) => BUILTIN_THEMES[/([a-z]+)-vertical$/u.exec(id)![1] as LookId];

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

    it.each([
      ['fixed-width', MEASURER],
      ['pessimistic', PESSIMISTIC_MEASURER],
      ['real', fontMeasurer(themeOf(id).fonts)],
    ] as const)('are where no platform covers them (%s)', (_, measurer) => {
      const free = freeRect('all');
      const found = cases.flatMap((entry) =>
        entry.moments.flatMap((moment) =>
          checkTextBoxes(entry.frame(measurer, moment), box, measurer).texts.flatMap((text) => {
            const at = placedIn(rect, box.width, lettersOf(text));
            const isFree =
              at.x0 >= free.x &&
              at.y0 >= free.y &&
              at.x1 <= free.x + free.width &&
              at.y1 <= free.y + free.height;
            return isFree ? [] : [`${text.id} "${text.text}" at ${round(at)} (${entry.where})`];
          }),
        ),
      );
      expect(cases.length).toBeGreaterThan(0);
      expect(new Set(found)).toEqual(new Set());
    });
  },
);

describe.each(PRESETS.map((preset) => [preset.name, preset] as const))(
  'the layout preset %s',
  (_, preset) => {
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
