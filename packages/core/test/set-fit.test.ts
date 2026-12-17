/**
 * The packs of the sets that fill their box (the strain graph, the leaderboard and the keys): they
 * draw at the scale their box's height gives them and lay their columns out across the box's
 * width at that scale. A box at the natural height keeps its text at its own size however narrow
 * it is; a box stored at the old 7/8 of the natural size looks as it did.
 */
import { describe, expect, it } from 'vitest';
import { SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { find, leftOf, setDrawing, state } from './set-pack-draw.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';

/** The three packs, with the id of the group that is as wide as the box is at the pack's scale. */
const FILLING = [
  { type: 'strainGraph', across: 'known' },
  { type: 'leaderboard', across: 'board' },
  { type: 'keys', across: 'row-1' },
] as const;

/** The natural boxes of the side blocks before they were put at their own height (7/8 of these). */
const OLD_NATURAL = {
  strainGraph: { width: 344, height: 162 },
  leaderboard: { width: 348, height: 400 },
  keys: { width: 320, height: 104 },
} as const;

describe('a pack that fills its box', () => {
  for (const { tokens } of CHECKED_SETS) {
    const { pack } = setDrawing(tokens);
    const draw = (type: string, box: { width: number; height: number }): GroupFrame => {
      const [fit] = frameIn(pack(type), state('normal', { box }), tokens.theme);
      return fit as GroupFrame;
    };

    for (const { type, across } of FILLING) {
      const natural = SET_BOXES[type];
      const size = { width: natural.width, height: natural.height };
      const wide = (fit: GroupFrame): number => find<GroupFrame>(fit.children, across)!.width;

      it(`${tokens.id} ${type}: is a stretching pack, drawn at scale 1 in its own box`, () => {
        expect(pack(type).box).toEqual({ resize: 'fill', ...size });
        expect(pack(type).place).toEqual({ x: natural.x, y: natural.y });
        const fit = draw(type, size);
        expect(fit.id).toBe('fit');
        expect([fit.scaleX, fit.scaleY]).toEqual([1, 1]);
        expect(wide(fit)).toBe(natural.width);
      });

      it(`${tokens.id} ${type}: keeps its scale and spreads its columns when only the width changes`, () => {
        const fit = draw(type, { width: natural.width + 60, height: natural.height });
        expect(fit.scaleX).toBe(1);
        expect(wide(fit)).toBe(natural.width + 60);
      });

      it(`${tokens.id} ${type}: scales with the height and lays out across the width at that scale`, () => {
        const fit = draw(type, { width: natural.width * 2, height: natural.height * 1.5 });
        expect(fit.scaleX).toBe(1.5);
        expect(fit.scaleY).toBe(1.5);
        expect(wide(fit)).toBeCloseTo((natural.width * 2) / 1.5, 9);
      });

      it(`${tokens.id} ${type}: keeps its columns apart in a narrow, tall box`, () => {
        // A narrow box of another style kept when the style changes (a key overlay's 72 by 160).
        const narrow = { width: 72, height: 160 };
        const problems = (
          box: { width: number; height: number },
          measurer?: typeof PESSIMISTIC_MEASURER,
        ) => {
          const nodes = frameIn(
            pack(type),
            state('normal', { box, ...(measurer === undefined ? {} : { measurer }) }),
            tokens.theme,
          );
          return checkTextBoxes(nodes, box).violations.filter(
            (found) => found.rule === 'same-row' || found.rule === 'stacked',
          );
        };
        for (const measurer of [undefined, PESSIMISTIC_MEASURER]) {
          const natural = SET_BOXES[type];
          expect(problems(narrow, measurer)).toEqual(
            problems({ width: natural.width, height: natural.height }, measurer),
          );
        }
        const fit = draw(type, narrow);
        // The pack keeps its natural width, not the 47 px or so the box leaves at this scale.
        expect(wide(fit)).toBeGreaterThanOrEqual(SET_BOXES[type].width);
        // What hangs out of the box goes to the right, but for the keys at the frame's right edge,
        // whose columns end at the box's right edge and the rest hangs out to the left.
        if (type === 'keys') {
          expect(fit.x).toBeLessThan(0);
          expect(fit.x + wide(fit) * fit.scaleX).toBeCloseTo(narrow.width, 6);
        } else {
          expect(fit.x).toBe(0);
        }
      });

      it(`${tokens.id} ${type}: draws a box stored at 7/8 of the old size at 7/8, across the old width`, () => {
        const old = OLD_NATURAL[type];
        const fit = draw(type, { width: old.width * 0.875, height: old.height * 0.875 });
        expect(fit.scaleX).toBeCloseTo(0.875, 12);
        expect(wide(fit)).toBeCloseTo(old.width, 9);
      });
    }

    it(`${tokens.id} keys: the count keeps its distance from the right edge, so only the trail changes`, () => {
      const at = (width: number): { x: number } => ({
        x: leftOf(draw('keys', { width, height: 104 }).children, 'count-1')!,
      });
      // A box 40 px wider (the old natural width) moves the column by as much; the trail takes
      // the rest.
      expect(at(320).x - at(280).x).toBe(40);
      // A narrower box keeps the natural width, so the column stays where it is.
      expect(at(250).x).toBe(at(280).x);
    });
  }
});
