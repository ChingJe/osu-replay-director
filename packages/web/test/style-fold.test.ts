import { describe, expect, it } from 'vitest';
import {
  TILES_PER_ROW,
  packsFoldKey,
  packsOpenByDefault,
  pickerView,
  styleFoldKey,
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

  it('remember each element type on its own', () => {
    expect(styleFoldKey('hp')).not.toBe(styleFoldKey('combo'));
    expect(styleFoldKey('hp')).not.toBe(packsFoldKey('hp'));
  });
});
