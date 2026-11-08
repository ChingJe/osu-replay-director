import { describe, expect, it } from 'vitest';
import {
  applyAppearance,
  currentBackdrop,
  withBackdrop,
  withDefaultBackdrop,
  withThemeLayout,
} from '../src/ui/appearance.ts';
import { DEFAULT_APPEARANCE, DEFAULT_BACKDROP } from '../src/prefs/appearance-prefs.ts';
import type { AppearanceSettings } from '../src/prefs/appearance-prefs.ts';

/** A stand-in for the root element that records what is set on it. */
function fakeRoot() {
  const attributes = new Map<string, string>();
  const properties = new Map<string, string>();
  return {
    attributes,
    properties,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    style: { setProperty: (name: string, value: string) => void properties.set(name, value) },
  };
}

describe('applyAppearance', () => {
  it('puts the defaults on the root', () => {
    const root = fakeRoot();
    applyAppearance(root, DEFAULT_APPEARANCE);
    expect(Object.fromEntries(root.attributes)).toEqual({
      'data-theme': 'c',
      'data-list-style': 'banners',
      'data-detail-side': 'left',
      'data-arc': 'on',
    });
    expect(root.properties.get('--backdrop-dim')).toBe('0.62');
  });

  it('follows every choice, and the dim of the theme in use', () => {
    const root = fakeRoot();
    const appearance: AppearanceSettings = {
      ...DEFAULT_APPEARANCE,
      theme: 'b',
      listStyle: 'grid',
      detailSide: 'right',
      arc: false,
      backdrop: { ...DEFAULT_BACKDROP, b: { blur: 10, dim: 0 } },
    };
    applyAppearance(root, appearance);
    expect(Object.fromEntries(root.attributes)).toEqual({
      'data-theme': 'b',
      'data-list-style': 'grid',
      'data-detail-side': 'right',
      'data-arc': 'off',
    });
    expect(root.properties.get('--backdrop-dim')).toBe('0');
    applyAppearance(root, { ...appearance, theme: 'a' });
    expect(root.properties.get('--backdrop-dim')).toBe('0.25');
  });
});

describe('the backdrop settings', () => {
  it('change only for the theme in use', () => {
    const appearance = { ...DEFAULT_APPEARANCE, theme: 'a' as const };
    const next = withBackdrop(appearance, { blur: 50 });
    expect(currentBackdrop(next)).toEqual({ blur: 50, dim: 25 });
    expect(next.backdrop.b).toEqual(DEFAULT_BACKDROP.b);
    expect(next.backdrop.c).toEqual(DEFAULT_BACKDROP.c);
    expect(appearance.backdrop.a).toEqual(DEFAULT_BACKDROP.a);
  });

  it('are whole numbers within the limits', () => {
    const appearance = DEFAULT_APPEARANCE;
    expect(currentBackdrop(withBackdrop(appearance, { blur: 75, dim: -4 }))).toEqual({
      blur: 60,
      dim: 0,
    });
    expect(currentBackdrop(withBackdrop(appearance, { blur: 12.6, dim: 95 }))).toEqual({
      blur: 13,
      dim: 90,
    });
    expect(currentBackdrop(withBackdrop(appearance, { blur: Number.NaN }))).toEqual(
      DEFAULT_BACKDROP[appearance.theme],
    );
  });

  it("go back to the theme's own values", () => {
    const tuned = withBackdrop({ ...DEFAULT_APPEARANCE, theme: 'c' }, { blur: 3, dim: 3 });
    const otherTuned = withBackdrop({ ...tuned, theme: 'a' }, { blur: 1 });
    const reset = withDefaultBackdrop({ ...otherTuned, theme: 'c' });
    expect(reset.backdrop.c).toEqual(DEFAULT_BACKDROP.c);
    expect(reset.backdrop.a).toEqual({ blur: 1, dim: 25 });
  });
});

describe("the theme's layout", () => {
  it('is the pairing each theme was designed with', () => {
    const start: AppearanceSettings = { ...DEFAULT_APPEARANCE, arc: false };
    expect(withThemeLayout({ ...start, theme: 'a' })).toMatchObject({
      listStyle: 'banners',
      detailSide: 'left',
      arc: true,
    });
    expect(withThemeLayout({ ...start, theme: 'b' })).toMatchObject({
      listStyle: 'rows',
      detailSide: 'right',
    });
    expect(withThemeLayout({ ...start, theme: 'c', detailSide: 'left' })).toMatchObject({
      listStyle: 'grid',
      detailSide: 'right',
    });
  });

  it('keeps the theme and the backdrop settings', () => {
    const tuned = withBackdrop({ ...DEFAULT_APPEARANCE, theme: 'a' }, { dim: 70 });
    const next = withThemeLayout(tuned);
    expect(next.theme).toBe('a');
    expect(next.backdrop).toEqual(tuned.backdrop);
  });
});
