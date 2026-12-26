/**
 * The second ink's copies the paper looks draw: a rectangle beside a paper rectangle, and the copy
 * of a text on a plate, either moved by position (a hugging group takes it in) or by a translate
 * (it takes up no room).
 */
import { describe, expect, it } from 'vitest';
import { inkCopy, inkRect, textInk } from '../src/style-packs/builtin/paper-draw.ts';
import { CLEAR } from '../src/style-packs/builtin/shared.ts';

describe('inkRect', () => {
  it('moves a numeric box right and down, and takes a missing x or y as 0', () => {
    expect(inkRect('a-ink', { x: -6, width: 10, height: 4 }, '#2a55e6', 4)).toEqual({
      type: 'rect',
      id: 'a-ink',
      x: -2,
      y: 4,
      width: 10,
      height: 4,
      fill: '#2a55e6',
    });
  });

  it('moves an expression as an expression and takes a pair of distances', () => {
    const node = inkRect('a-ink', { x: 'box.width', y: 2, width: 1, height: 1 }, '#000', [3, 5]);
    expect(node.x).toBe('(box.width) + 3');
    expect(node.y).toBe(7);
  });

  it('can stay in place and be drawn away by a translate', () => {
    const node = inkRect('a-ink', { width: '100%', height: '100%' }, '#000', 3, {}, 'translate');
    expect(node).toEqual({
      type: 'rect',
      id: 'a-ink',
      width: '100%',
      height: '100%',
      fill: '#000',
      translate: [3, 3],
    });
  });
});

describe('inkCopy and textInk', () => {
  const text = {
    type: 'text',
    id: 'pp',
    x: 10,
    y: '(top)',
    colour: '#111111',
    plate: { fill: '#eee5d3', padding: [2, 4] },
  } as const;

  it('copies a node under a new id, moved by position or by translate', () => {
    expect(inkCopy(text, 2, 'position', {})).toMatchObject({
      id: 'pp-ink',
      x: 12,
      y: '((top)) + 2',
    });
    const moved = inkCopy(text, 2, 'translate', {}, 'other');
    expect(moved).toMatchObject({ id: 'other', x: 10, translate: [2, 2] });
  });

  it('leaves the text’s shadow off the copy', () => {
    const shadowed = { ...text, shadow: { x: 4, y: 4, blur: 0, colour: '#2a55e6' } };
    expect(textInk(shadowed, '#2a55e6', 4, 'translate').shadow).toBeUndefined();
    expect(inkCopy(shadowed, 4, 'translate', {}).shadow).toEqual(shadowed.shadow);
  });

  it('draws a text plate in the ink with the text itself in no colour', () => {
    const twin = textInk(text, '#2a55e6', 4, 'translate');
    expect(twin.colour).toBe(CLEAR);
    expect(twin.plate).toEqual({ fill: '#2a55e6', padding: [2, 4] });
    expect(twin.translate).toEqual([4, 4]);
  });
});
