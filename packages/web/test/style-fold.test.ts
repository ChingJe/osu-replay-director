import { describe, expect, it } from 'vitest';
import { ELEMENT_TYPES, SCENE_KINDS } from '@ord/core';
import { parseStudioLayout } from '../src/prefs/studio-layout-prefs.ts';
import {
  THEME_FOLD_KEY,
  TILES_PER_ROW,
  packsFoldKey,
  packsOpenByDefault,
  pickerView,
  styleFold,
} from '../src/studio/style/style-fold.ts';

const builtin = ['skin', 'plain'];
const packs = ['a', 'b', 'c', 'd'];

describe('the style picker folds', () => {
  it('show every tile when both parts are open', () => {
    expect(pickerView(builtin, packs, 'a', true, true)).toEqual({
      builtin,
      packsHeading: true,
      packs,
    });
  });

  it('show only the style in use when the whole picker is folded', () => {
    expect(pickerView(builtin, packs, 'plain', false, true)).toEqual({
      builtin: ['plain'],
      packsHeading: false,
      packs: [],
    });
    expect(pickerView(builtin, packs, 'c', false, true)).toEqual({
      builtin: [],
      packsHeading: false,
      packs: ['c'],
    });
  });

  it('show the style in use in a folded group of packs, and nothing when it is not one of them', () => {
    expect(pickerView(builtin, packs, 'c', true, false)).toEqual({
      builtin,
      packsHeading: true,
      packs: ['c'],
    });
    expect(pickerView(builtin, packs, 'skin', true, false).packs).toEqual([]);
  });

  it('show no group heading without installed packs, and no tile for a style that is not installed', () => {
    expect(pickerView(builtin, [], 'skin', true, true).packsHeading).toBe(false);
    expect(pickerView(builtin, packs, 'gone', false, true)).toEqual({
      builtin: [],
      packsHeading: false,
      packs: [],
    });
  });

  it('start the group folded only when its tiles are more than a row', () => {
    expect(packsOpenByDefault(TILES_PER_ROW)).toBe(true);
    expect(packsOpenByDefault(TILES_PER_ROW + 1)).toBe(false);
    expect(packsOpenByDefault(0)).toBe(true);
  });

  it('keep one state for every element and card, folded at first, and one for the thumbnail', () => {
    for (const type of [...ELEMENT_TYPES, ...SCENE_KINDS])
      expect(styleFold(type)).toEqual(styleFold('results'));
    expect(styleFold('results').open).toBe(false);
    expect(styleFold('thumbnail').open).toBe(true);
    const keys = [
      styleFold('hp').key,
      styleFold('thumbnail').key,
      packsFoldKey('hp'),
      THEME_FOLD_KEY,
    ];
    expect(new Set(keys).size).toBe(4);
  });

  it('are kept with the studio’s layout, and what earlier versions kept is not read', () => {
    const read = (stored: object): Readonly<Record<string, boolean>> =>
      parseStudioLayout(JSON.parse(JSON.stringify({ styleFolds: stored }))).styleFolds;
    const earlier = read({ 'style:hp': true, 'style:results': true, theme: true });
    for (const type of ['hp', 'results']) expect(earlier[styleFold(type).key]).toBeUndefined();
    expect(earlier[THEME_FOLD_KEY]).toBeUndefined();
    const chosen = { [styleFold('hp').key]: true, [THEME_FOLD_KEY]: true };
    expect(read(chosen)).toEqual(chosen);
  });
});
