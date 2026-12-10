/**
 * A polygon drawn from a list whose points follow from the list alone is worked out once for a
 * list, not in every frame (a strain chart of hundreds of points is drawn in every frame of a
 * card); one whose points read anything of the frame is worked out in every frame.
 */
import { describe, expect, it } from 'vitest';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import type { PolygonFrame } from '../src/style-packs/run/frame-types.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { MEASURER, only, packWith } from './style-pack-run-fixtures.ts';

const STRAINS = [
  { x: 0.1, aim: 0.5 },
  { x: 0.2, aim: 1 },
  { x: 0.3, aim: 0.75 },
];

/** Draws `polygon` (over `strains`) again and again as a pack renderer does: one program, one scope. */
function drawer(polygon: Record<string, unknown>) {
  const program = compilePack(
    packWith({ root: [{ type: 'polygon', each: 'strains', ...polygon }] }, 'strainGraph'),
  );
  const scope = new FrameScope(program.vars, null);
  scope.params = new Map();
  scope.box = { width: 100, height: 50 };
  return (strains: unknown, position = 0): PolygonFrame => {
    scope.values = new Map<string, Value>([
      ['strains', strains as Value],
      ['strains.position', position],
    ]);
    scope.beginFrame();
    const nodes = evaluateFrame(program, scope, MEASURER, {
      colour: colourOfHex('#ffffff')!,
      font: 'body',
      size: 16,
      weight: 400,
    });
    return only(nodes, 'polygon');
  };
}

describe('the points of a polygon drawn from a list', () => {
  const FOLLOWS = { pointX: 'item.x * 100', pointY: '50 - item.aim * 20' };

  it('are the same arrays while the list is the same list', () => {
    const draw = drawer({ ...FOLLOWS, before: [[0, 50]], after: [['last.x', 50]] });
    const first = draw(STRAINS);
    const second = draw(STRAINS, 16);
    expect(second.points).toBe(first.points);
    expect(second.linePoints).toBe(first.linePoints);
    expect([...first.points]).toEqual([0, 50, 10, 40, 20, 30, 30, 35, 30, 50]);
  });

  it('are worked out again for another list', () => {
    const draw = drawer(FOLLOWS);
    const first = draw(STRAINS);
    const other = draw([{ x: 0.5, aim: 0 }]);
    expect(other.points).not.toBe(first.points);
    expect([...other.points]).toEqual([50, 50]);
    expect([...draw(STRAINS).points]).toEqual([...first.points]);
  });

  it('are worked out in every frame when a point reads a value of the frame or the box', () => {
    const byPosition = drawer({
      pointX: 'item.x * 100',
      pointY: '50 - item.aim * 20 + strains.position',
    });
    expect([...byPosition(STRAINS, 0).points]).toEqual([10, 40, 20, 30, 30, 35]);
    expect([...byPosition(STRAINS, 5).points]).toEqual([10, 45, 20, 35, 30, 40]);
    const byBox = drawer({ pointX: 'item.x * box.width', pointY: '10' });
    expect(byBox(STRAINS).points[0]).toBe(10);
  });

  it('are worked out in every frame when they are cut', () => {
    const cut = drawer({ ...FOLLOWS, untilX: '15' });
    expect(cut(STRAINS).points).not.toBe(cut(STRAINS).points);
  });
});
