/**
 * The points of a polygon drawn from a list (a strain graph of hundreds of points) are worked out
 * again only when the list or something its expressions read of the frame changes.
 */
import { describe, expect, it } from 'vitest';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import type { FrameNode, PolygonFrame } from '../src/style-packs/run/frame-types.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import type { PackProgram } from '../src/style-packs/run/program.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { MEASURER, only, packWith } from './style-pack-run-fixtures.ts';

const STRAINS = [
  { x: 0.1, aim: 0.5 },
  { x: 0.2, aim: 1 },
  { x: 0.3, aim: 0.75 },
];

/** Draws `polygon` (over `strains`) again and again as a pack renderer does: one program, one scope. */
function drawer(polygon: Record<string, unknown>, parts: Record<string, unknown> = {}) {
  const program = compilePack(
    packWith({ root: [{ type: 'polygon', each: 'strains', ...polygon }], ...parts }, 'strainGraph'),
  );
  return drawerOf(program, new FrameScope(program.vars));
}

interface Frame {
  readonly width?: number;
  readonly params?: Record<string, Value>;
  readonly theme?: Record<string, Value>;
}

function drawerOf(program: PackProgram, scope: FrameScope) {
  const draw = framesOf(program, scope);
  return (...input: Parameters<typeof draw>): PolygonFrame => only(draw(...input), 'polygon');
}

function framesOf(program: PackProgram, scope: FrameScope) {
  return (strains: unknown, position = 0, frame: Frame = {}): FrameNode[] => {
    scope.box = { width: frame.width ?? 100, height: 50 };
    scope.params = new Map(Object.entries(frame.params ?? {}));
    scope.theme = new Map(Object.entries(frame.theme ?? {}));
    scope.values = new Map<string, Value>([
      ['strains', strains as Value],
      ['strains.position', position],
    ]);
    scope.beginFrame();
    return evaluateFrame(program, scope, MEASURER, {
      colour: colourOfHex('#ffffff')!,
      font: 'body',
      size: 16,
      weight: 400,
    });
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

  it('follow a value, the box, a parameter, the theme and a variable the points read', () => {
    const draw = drawer(
      {
        pointX: 'item.x * var(--span)',
        pointY: 'item.aim * var(--rise) + strains.position + theme.letterSpacing',
      },
      {
        params: [
          { key: 'rise', kind: 'number', label: 'Rise', default: 20, min: 0, max: 50, step: 1 },
        ],
        vars: { span: 'box.width * 1' },
      },
    );
    const usual = { width: 100, params: { rise: 20 }, theme: { 'theme.letterSpacing': 0 } };
    const first = draw(STRAINS, 0, usual);
    expect([...first.points]).toEqual([10, 10, 20, 20, 30, 15]);
    expect(draw(STRAINS, 0, structuredClone(usual)).points).toBe(first.points);
    const frames: readonly [string, number, Frame, number[]][] = [
      ['value', 5, usual, [10, 15, 20, 25, 30, 20]],
      ['box', 0, { ...usual, width: 200 }, [20, 10, 40, 20, 60, 15]],
      ['parameter', 0, { ...usual, params: { rise: 40 } }, [10, 20, 20, 40, 30, 30]],
      ['theme', 0, { ...usual, theme: { 'theme.letterSpacing': 1 } }, [10, 11, 20, 21, 30, 16]],
    ];
    for (const [name, position, frame, points] of frames) {
      expect([...draw(STRAINS, position, frame).points], name).toEqual(points);
      expect([...draw(STRAINS, 0, usual).points], `back from another ${name}`).toEqual([
        ...first.points,
      ]);
    }
  });

  it('follow what only the branch not taken, the added points or the cut read', () => {
    const branch = drawer({
      pointX: 'item.x * 100',
      pointY: 'item.x > 0.9 ? strains.position : 1',
    });
    const high = [{ x: 0.95, aim: 1 }];
    expect([...branch(high, 3).points]).toEqual([95, 3]);
    expect([...branch(high, 4).points]).toEqual([95, 4]);
    const added = drawer({ ...FOLLOWS, before: [[0, 'strains.position']] });
    expect([...added(STRAINS, 3).points].slice(0, 2)).toEqual([0, 3]);
    expect([...added(STRAINS, 4).points].slice(0, 2)).toEqual([0, 4]);
    const cut = drawer({ ...FOLLOWS, untilX: 'strains.position * 100' });
    const early = cut(STRAINS, 0.15).points;
    expect([...early]).toEqual([10, 40, 15, 35]);
    expect(cut(STRAINS, 0.15).points).toBe(early);
    expect([...cut(STRAINS, 0.2).points]).toEqual([10, 40, 20, 30, 20, 30]);
  });

  it.each([
    ['cut', { untilX: '(index + 1) * 10 + 5' }, [[15], [25], [30]]],
    ['first point', { before: [['item.x * 1000', 0]] }, [[100], [200], [300]]],
    ['last point', { after: [['index * count * 100', 0]] }, [[0], [300], [600]]],
  ] as const)('are of its own copy in a repeat whose items give the %s', (part, reading, xs) => {
    const program = compilePack(
      packWith(
        {
          root: [
            {
              type: 'repeat',
              each: 'strains',
              max: 3,
              item: { type: 'polygon', each: 'strains', ...FOLLOWS, ...reading },
            },
          ],
        },
        'strainGraph',
      ),
    );
    const frame = framesOf(program, new FrameScope(program.vars));
    for (const nodes of [frame(STRAINS), frame(STRAINS)]) {
      const points = only(nodes, 'group').children.map((node) => (node as PolygonFrame).points);
      expect(points.map((of) => [part === 'first point' ? of[0] : of.at(-2)])).toEqual(xs);
    }
  });

  it('are worked out in every frame when they follow the clock', () => {
    const draw = drawer({ ...FOLLOWS, pointY: 'transition(hp, 100ms, linear) ?? 1' });
    expect(draw(STRAINS).points).not.toBe(draw(STRAINS).points);
  });

  it('are kept apart for two elements drawn from one program', () => {
    const program = compilePack(
      packWith(
        {
          root: [{ type: 'polygon', each: 'strains', pointX: 'item.x * box.width', pointY: '10' }],
        },
        'strainGraph',
      ),
    );
    const one = drawerOf(program, new FrameScope(program.vars));
    const two = drawerOf(program, new FrameScope(program.vars));
    const first = one(STRAINS, 0, { width: 100 });
    expect(two(STRAINS, 0, { width: 200 }).points[0]).toBe(20);
    expect(one(STRAINS, 0, { width: 100 }).points).toBe(first.points);
  });
});
