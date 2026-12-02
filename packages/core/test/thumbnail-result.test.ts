/**
 * What a thumbnail says of how the play went: the result, the label of the combo, the default
 * caption and the caption's accent runs, from numbers and texts alone.
 */
import { describe, expect, it } from 'vitest';
import {
  captionParts,
  comboLabel,
  countOf,
  defaultCaption,
  resultOf,
  shortCombo,
} from '../src/thumbnail/thumbnail-result.ts';

describe('the result of a play', () => {
  it('is a full combo without misses and slider breaks', () => {
    expect(resultOf(0, 0)).toEqual({ kind: 'fc', text: 'FC', sub: null });
    // A count the data does not tell is no break.
    expect(resultOf(0, null)).toEqual({ kind: 'fc', text: 'FC', sub: null });
  });

  it('writes the misses, and the slider breaks under them', () => {
    expect(resultOf(3, 0)).toEqual({ kind: 'miss', text: '3x', sub: null });
    expect(resultOf(3, 2)).toEqual({ kind: 'miss', text: '3x', sub: '2xSB' });
    expect(resultOf(1, null)).toEqual({ kind: 'miss', text: '1x', sub: null });
  });

  it('writes the slider breaks alone when there is no miss', () => {
    expect(resultOf(0, 1)).toEqual({ kind: 'sb', text: '1xSB', sub: null });
    expect(resultOf(null, 4)).toEqual({ kind: 'sb', text: '4xSB', sub: null });
  });

  it('is nothing for a failed play that has no miss and no slider break', () => {
    expect(resultOf(0, 0, true)).toBeNull();
    expect(resultOf(2, 0, true)?.kind).toBe('miss');
    expect(resultOf(0, 1, true)?.kind).toBe('sb');
  });

  it('is nothing when the data tells neither', () => {
    expect(resultOf(null, null)).toBeNull();
    expect(resultOf(null, 0)).toBeNull();
  });
});

describe('the label of the combo', () => {
  it('writes a full combo as it is, with no separator between thousands', () => {
    const fc = resultOf(0, 0);
    expect(comboLabel(fc, '9288', '9288')).toBe('9288x');
    expect(comboLabel(fc, '842', '842')).toBe('842x');
    expect(comboLabel(fc, '1,234', undefined)).toBe('1234x');
  });

  it('writes how far a play got in thousands with one decimal, and small numbers as they are', () => {
    const broken = resultOf(3, 0);
    expect(comboLabel(broken, '2400', '9288')).toBe('2.4K / 9.3K');
    expect(comboLabel(broken, '842', '950')).toBe('842 / 950');
    expect(comboLabel(broken, '999', '1000')).toBe('999 / 1000');
    // A combo that fell short never reads as the full one, nor in two forms.
    expect(comboLabel(broken, '9990', '9999')).toBe('9990 / 9999');
    expect(comboLabel(broken, '1000', '1049')).toBe('1000 / 1049');
    expect(comboLabel(broken, '9899', '9999')).toBe('9.9K / 10.0K');
    expect(comboLabel(broken, '9999', '9999')).toBe('10.0K / 10.0K');
    // Slider breaks alone are not a full combo either.
    expect(comboLabel(resultOf(0, 1), '500', '1500')).toBe('500 / 1500');
  });

  it('is nothing without the play’s combo, and falls back to the combo alone without the beatmap’s', () => {
    expect(comboLabel(resultOf(0, 0), undefined, '9288')).toBeNull();
    expect(comboLabel(resultOf(2, 0), '2400', undefined)).toBe('2400x');
    expect(comboLabel(null, '2400', '9288')).toBe('2400x');
  });

  it('shortens a thousand and more only, to the nearest tenth of a thousand', () => {
    expect(shortCombo(999)).toBe('999');
    expect(shortCombo(1000)).toBe('1.0K');
    expect(shortCombo(1250)).toBe('1.3K');
    expect(shortCombo(9288)).toBe('9.3K');
    expect(shortCombo(9950)).toBe('10.0K');
    expect(shortCombo(9999)).toBe('10.0K');
    expect(shortCombo(99_999)).toBe('100.0K');
  });

  it('reads a typed combo as the number it says: thousands separators and a K', () => {
    const broken = resultOf(3, 0);
    expect(comboLabel(broken, '1,000', '2,000')).toBe('1.0K / 2.0K');
    expect(comboLabel(broken, '1.2K', '9.3k')).toBe('1.2K / 9.3K');
    expect(comboLabel(resultOf(0, 0), '1.2K', undefined)).toBe('1200x');
  });

  it('reads a K as a thousand only right after the number', () => {
    expect(countOf('1,000')).toBe(1000);
    expect(countOf('#12')).toBe(12);
    expect(countOf('3 misses')).toBe(3);
    expect(countOf('1.2K')).toBe(1200);
    expect(countOf('1.2 k')).toBe(1200);
    expect(countOf('12 keys')).toBe(12);
    expect(countOf('12keys')).toBe(12);
    expect(countOf('12 k keys')).toBe(12);
    expect(countOf('none')).toBeNull();
  });
});

describe('the default caption', () => {
  it('is the place, the mods in the accent and the result, each only when there', () => {
    expect(defaultCaption(2, ['FL'], resultOf(0, 0))).toBe('#2 {FL} FC');
    expect(defaultCaption(null, ['HD', 'DT'], resultOf(3, 0))).toBe('{HDDT} 3x');
    expect(defaultCaption(1, [], resultOf(0, 2))).toBe('#1 2xSB');
    expect(defaultCaption(null, [], null)).toBe('');
  });

  it('writes the place as a number after a hash, never as an ordinal', () => {
    expect([1, 2, 3, 11, 21, 101].map((place) => defaultCaption(place, [], null))).toEqual([
      '#1',
      '#2',
      '#3',
      '#11',
      '#21',
      '#101',
    ]);
  });
});

describe('the caption’s runs', () => {
  it('puts the words in braces in the accent and drops the braces', () => {
    expect(captionParts('#2 {FL} FC')).toEqual([
      { text: '#2', accent: false, space: false },
      { text: 'FL', accent: true, space: true },
      { text: 'FC', accent: false, space: true },
    ]);
  });

  it('keeps no space where there was none', () => {
    expect(captionParts('a{b}c')).toEqual([
      { text: 'a', accent: false, space: false },
      { text: 'b', accent: true, space: false },
      { text: 'c', accent: false, space: false },
    ]);
    expect(captionParts('{one} {two}')).toEqual([
      { text: 'one', accent: true, space: false },
      { text: 'two', accent: true, space: true },
    ]);
  });

  it('shows a brace without a partner as typed', () => {
    expect(captionParts('a { b')).toEqual([{ text: 'a { b', accent: false, space: false }]);
    expect(captionParts('a } b')).toEqual([{ text: 'a } b', accent: false, space: false }]);
    expect(captionParts('{open {FL} x')).toEqual([
      { text: '{open', accent: false, space: false },
      { text: 'FL', accent: true, space: true },
      { text: 'x', accent: false, space: true },
    ]);
  });

  it('has no run for an empty caption, an empty group or only spaces', () => {
    expect(captionParts('')).toEqual([]);
    expect(captionParts('{}')).toEqual([]);
    expect(captionParts('   ')).toEqual([]);
  });

  it('keeps the spaces inside a run', () => {
    expect(captionParts('{two words}  end')).toEqual([
      { text: 'two words', accent: true, space: false },
      { text: 'end', accent: false, space: true },
    ]);
  });
});
