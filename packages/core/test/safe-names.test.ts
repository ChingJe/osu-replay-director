import { describe, expect, it } from 'vitest';
import { isSafeSegment } from '../src/safe-names.ts';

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
    ]) {
      expect(isSafeSegment(name)).toBe(false);
    }
  });
});
