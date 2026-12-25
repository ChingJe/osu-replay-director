/** The numbers built-in styles write for what phones cover, which they cannot read from `edit/`. */
import { describe, expect, it } from 'vitest';
import { COVERED_BY_ANY } from '../src/edit/platform-areas.ts';
import { LEFT, TEXT_WIDTH } from '../src/style-packs/builtin/cards/vertical/drawing.ts';
import { VERTICAL_HIT_ERROR } from '../src/style-packs/builtin/sets/vertical/geometry.ts';
import { REFERENCE_FRAMES } from '../src/styles/reference-frame.ts';

const { buttons } = COVERED_BY_ANY;

describe('the copies of what the platforms cover', () => {
  it('end the texts of the vertical cards where the buttons begin', () => {
    expect(LEFT + TEXT_WIDTH).toBe(buttons.left);
  });

  it('put the hit error left of the buttons, as far from the other side', () => {
    const { x, width } = VERTICAL_HIT_ERROR;
    expect(x + width).toBe(buttons.left);
    expect(x).toBe(REFERENCE_FRAMES.vertical.width - buttons.left);
  });
});
