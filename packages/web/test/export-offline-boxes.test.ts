/**
 * The boxes of the looks whose file is missing: they have no part in the export, but their
 * clips draw the placeholder, so the compositor needs their box.
 */
import { CLASSIC_THEME } from '@ord/core';
import { describe, expect, it } from 'vitest';
import type { ElementLook } from '@ord/core/edit';
import { ADDED_ELEMENT_BOX, styleDefaultBox } from '../src/render/hud/hud-styles.ts';

const SHA = 'a'.repeat(64);

function picture(extra: Partial<ElementLook> = {}): ElementLook {
  return {
    type: 'image',
    styleId: 'builtin:image.plain',
    options: { file: SHA, fit: 'contain' },
    theme: CLASSIC_THEME,
    ...extra,
  };
}

describe('styleDefaultBox', () => {
  it('gives the box the style puts an element with no rectangle of its own in', () => {
    for (const type of ['image', 'video', 'text'] as const) {
      const style = { image: 'plain', video: 'plain', text: 'plain' }[type];
      const element = picture({ type, styleId: `builtin:${type}.${style}` });
      expect(styleDefaultBox(element)).toEqual(ADDED_ELEMENT_BOX);
    }
    // A copy: the caller may not change the style's.
    const box = styleDefaultBox(picture())!;
    box.x += 1;
    expect(styleDefaultBox(picture())).toEqual(ADDED_ELEMENT_BOX);
  });
});
