/**
 * The boxes of the looks whose file is missing: they have no part in the export, but their
 * clips draw the placeholder, so the compositor needs their box.
 */
import { BUILTIN_STYLES, CLASSIC_THEME, SCENE_KINDS } from '@ord/core';
import { describe, expect, it } from 'vitest';
import type { ElementLook } from '@ord/core/edit';
import { ADDED_ELEMENT_BOX, styleDefaultBox } from '../src/render/hud/hud-styles.ts';

const SCENES: readonly string[] = SCENE_KINDS;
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
      expect(styleDefaultBox(element, 'horizontal')).toEqual(ADDED_ELEMENT_BOX);
    }
    // A copy: the caller may not change the style's.
    const box = styleDefaultBox(picture(), 'horizontal')!;
    box.x += 1;
    expect(styleDefaultBox(picture(), 'horizontal')).toEqual(ADDED_ELEMENT_BOX);
  });

  it('is at the same share of a video of the other shape, at its own size and inside it', () => {
    // The middle of the frame stays the middle.
    const middle = { x: 340, y: 860, width: 400, height: 200 };
    expect(styleDefaultBox(picture(), 'vertical')).toEqual(middle);
    for (const style of BUILTIN_STYLES.styles) {
      if (style.type === 'thumbnail' || SCENES.includes(style.type)) continue;
      const look = { type: style.type as ElementLook['type'], styleId: style.id, options: {} };
      const own = styleDefaultBox(look, 'horizontal');
      const tall = styleDefaultBox(look, 'vertical');
      if (own === null || tall === null) continue;
      expect([tall.width, tall.height], style.id).toEqual([own.width, own.height]);
      if (own.width <= 1080) {
        expect(tall.x, style.id).toBeGreaterThanOrEqual(0);
        expect(tall.x + tall.width, style.id).toBeLessThanOrEqual(1080);
      }
      expect(tall.y + tall.height, style.id).toBeLessThanOrEqual(1920);
    }
  });
});
