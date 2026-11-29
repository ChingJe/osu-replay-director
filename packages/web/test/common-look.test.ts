// What several element clips have in common: type, style and option values, and what differs.
import { BUILTIN_STYLES, resolveStoredOptions } from '@ord/core';
import type { StyledType } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { commonLook } from '../src/studio/panel/common-look.ts';

const DEFAULTS = { size: 40, bold: false, colour: 'accent' };
/** What a clip is drawn with: its stored options over the defaults of the one style it knows. */
const defaults = (look: { styleId: string; options: Record<string, unknown> }) =>
  look.styleId === 'known' ? ({ ...DEFAULTS, ...look.options } as typeof DEFAULTS) : null;

function clip(
  type: ElementClip['type'],
  styleId: string,
  options: ElementClip['options'] = {},
): ElementClip {
  return { type, styleId, options } as ElementClip;
}

describe('the look several element clips share', () => {
  it('is the style and every option when the clips are alike, an option left out standing for its default', () => {
    const look = commonLook(
      [clip('score', 'known', { size: 40 }), clip('score', 'known', { bold: false })],
      defaults,
    );
    expect(look).toMatchObject({ type: 'score', styleId: 'known', options: DEFAULTS });
    expect(look.mixed.size).toBe(0);
  });

  it('has no style when the clips are in different styles, and then shows no options', () => {
    const look = commonLook([clip('score', 'known'), clip('score', 'other')], defaults);
    expect(look.type).toBe('score');
    expect(look.styleId).toBeNull();
    expect(look.options).toEqual({});
    expect(look.mixed.size).toBe(0);
  });

  it('lists the options whose values differ and leaves them out of the values', () => {
    const look = commonLook(
      [
        clip('score', 'known', { size: 50, bold: true }),
        clip('score', 'known', { size: 60, bold: true }),
      ],
      defaults,
    );
    expect([...look.mixed]).toEqual(['size']);
    expect(look.options).toEqual({ bold: true, colour: 'accent' });
  });

  it('has no type when the clips are of different types', () => {
    const look = commonLook([clip('score', 'known'), clip('combo', 'known')], defaults);
    expect(look.type).toBeNull();
    expect(look.styleId).toBeNull();
  });

  it('treats a style it does not know as having no options', () => {
    const look = commonLook([clip('score', 'gone'), clip('score', 'gone')], defaults);
    expect(look).toMatchObject({ type: 'score', styleId: 'gone', options: {} });
  });
});

describe('the look several leaderboards share', () => {
  const styleId = 'builtin:leaderboard.classic';
  const drawn = (look: { styleId: string; options: Record<string, unknown> }) => {
    const style = BUILTIN_STYLES.get(look.styleId);
    return style === undefined ? null : resolveStoredOptions(style, look.options).values;
  };

  it('has the order the clips are drawn with: score for one stored without an order', () => {
    const stored = { rows: 5 };
    const look = commonLook(
      [clip('leaderboard', styleId, stored), clip('leaderboard', styleId, stored)],
      drawn,
    );
    expect(look.options.order).toBe('score');
    expect(look.mixed.has('order')).toBe(false);
    // Another stored with an order that is the default of a new one differs from them.
    const other = commonLook(
      [
        clip('leaderboard', styleId, stored),
        clip('leaderboard', styleId, { rows: 5, order: 'pp' }),
      ],
      drawn,
    );
    expect(other.mixed.has('order')).toBe(true);
    // Two stored by pp, and a new one, agree.
    const pp = commonLook(
      [
        clip('leaderboard', styleId, { order: 'pp' }),
        clip('leaderboard', styleId, { order: 'pp' }),
      ],
      drawn,
    );
    expect(pp.options.order).toBe('pp');
  });
});

describe('the look several cards share', () => {
  /** A card clip, as `cardStyleRows` hands it over: its scene is the type. */
  const card = (scene: StyledType, styleId: string, options: Record<string, never> = {}) => ({
    type: scene,
    styleId,
    options,
  });

  it('is the scene as the type, with the style and options of the cards when they are alike', () => {
    const look = commonLook(
      [card('results', 'known', { size: 40 } as never), card('results', 'known')],
      defaults,
    );
    expect(look).toMatchObject({ type: 'results', styleId: 'known', options: DEFAULTS });
  });

  it('has no style when the cards are in different styles, and no type for cards of different kinds', () => {
    expect(
      commonLook([card('results', 'known'), card('results', 'other')], defaults).styleId,
    ).toBeNull();
    const mixed = commonLook([card('results', 'known'), card('playerCard', 'known')], defaults);
    expect(mixed.type).toBeNull();
    expect(mixed.styleId).toBeNull();
    // Nor is a card like an element of the same style.
    expect(
      commonLook([card('results', 'known'), clip('score', 'known')], defaults).type,
    ).toBeNull();
  });
});
