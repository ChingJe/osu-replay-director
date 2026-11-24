// What several element clips have in common: type, style and option values, and what differs.
import type { ElementClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { commonLook } from '../src/studio/panel/common-look.ts';

const DEFAULTS = { size: 40, bold: false, colour: 'accent' };
const defaults = (styleId: string) => (styleId === 'known' ? DEFAULTS : null);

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
