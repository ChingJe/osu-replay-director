import { describe, expect, it } from 'vitest';
import {
  hasControlCharacters,
  isReservedDeviceName,
  isSafeSegment,
  removeForbiddenCharacters,
  stripControlCharacters,
} from '../src/safe-names.ts';

describe('isSafeSegment', () => {
  it('accepts ordinary file names', () => {
    for (const name of [
      'a',
      'Audio.MP3',
      '.hidden',
      'a..b',
      '...a',
      'name with spaces',
      '日本語',
      'CONSOLE.png',
      'com10.wav',
      'lpt.png',
      'com.wav',
      '😀.png',
      // C1 controls: what Latin-1 makes of Shift-JIS lead bytes in old archives.
      '\u0095\u0088\u0096\u00ca.png',
      'a\u0085',
    ]) {
      expect(isSafeSegment(name)).toBe(true);
    }
  });

  it('rejects everything that is not a single entry name', () => {
    for (const name of [
      '',
      '.',
      '..',
      '...',
      '. .',
      ' ',
      'a/b',
      'a\\b',
      'C:',
      'a:b',
      'a\u0000',
      '\u001f',
      '\u007f',
      'x.',
      'x ',
      'a<b',
      'a>b',
      'a"b',
      'a|b',
      'a?b',
      'a*b',
      'file.png:stream',
      'CON',
      'con',
      'nul.png',
      'NUL .png',
      'Aux.tar.gz',
      'COM1',
      'lpt9.txt',
      'COM¹',
      'CONIN$',
      'conout$.log',
      'COM0',
      'com²',
      'LPT³.txt',
      'CON .txt',
      '\ud800',
      'a\udc00b',
    ]) {
      expect(isSafeSegment(name)).toBe(false);
    }
  });
});

describe('isReservedDeviceName', () => {
  it('matches the stem before the first dot, without its trailing spaces', () => {
    for (const name of [
      'CON',
      'con.txt',
      'NUL .png',
      'Aux.tar.gz',
      'COM0',
      'com¹',
      'LPT9',
      'CONIN$',
      'CONOUT$.log',
    ]) {
      expect(isReservedDeviceName(name), name).toBe(true);
    }
    for (const name of ['CONSOLE', 'com10', 'lpt', ' con', 'my nul', 'a.con']) {
      expect(isReservedDeviceName(name), name).toBe(false);
    }
  });
});

describe('removeForbiddenCharacters', () => {
  it('removes separators, Windows-forbidden characters, controls and lone surrogates', () => {
    expect(removeForbiddenCharacters('a/b\\c:d<e>f"g|h?i*j')).toBe('abcdefghij');
    expect(removeForbiddenCharacters('a\u0000b\u001fc\u007fd\u0085e')).toBe('abcde');
    expect(removeForbiddenCharacters('a\ud800b\udc00c')).toBe('abc');
  });

  it('keeps surrogate pairs and ordinary punctuation', () => {
    expect(removeForbiddenCharacters('😀 [x] (y) #%&.png')).toBe('😀 [x] (y) #%&.png');
  });
});

describe('control characters', () => {
  const c0 = 'a\u0000b\u001fc\u007fd';
  const c1 = 'e\u0080f\u009fg';
  const bidi = 'h\u202ei\u2066j\u200fk\u061cl';

  it('finds C0, DEL and C1 characters', () => {
    expect(hasControlCharacters('plain text')).toBe(false);
    expect(hasControlCharacters(c0)).toBe(true);
    expect(hasControlCharacters(c1)).toBe(true);
    expect(hasControlCharacters(bidi)).toBe(false);
  });

  it('takes out C0, DEL and C1 characters by default', () => {
    expect(stripControlCharacters(c0)).toBe('abcd');
    expect(stripControlCharacters(c1)).toBe('efg');
    expect(stripControlCharacters(bidi)).toBe(bidi);
  });

  it('puts a replacement in the place of each character', () => {
    expect(stripControlCharacters('a\nb\u0085c', { replacement: ' ' })).toBe('a b c');
  });

  it('leaves the C1 characters alone when asked to', () => {
    expect(stripControlCharacters(c0 + c1, { keepC1: true })).toBe('abcd' + c1);
  });

  it('also takes out the marks that reverse the direction of text when asked to', () => {
    expect(stripControlCharacters(bidi + c0 + c1, { bidiMarks: true })).toBe('hijklabcdefg');
  });
});
