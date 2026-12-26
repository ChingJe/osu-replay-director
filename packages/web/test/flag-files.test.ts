/** The flag files: every country a player can have has one, at the shape a style is told. */
import { describe, expect, it } from 'vitest';
import { COUNTRY_CODES, flagRatio, flagValue } from '@ord/core';
import { flagFile, sizedFlag } from '../src/render/media/flag-files.ts';
import nepal from '../../../node_modules/flag-icons/flags/4x3/np.svg?raw';

const FILES = import.meta.glob<string>(
  [
    '../../../node_modules/flag-icons/flags/4x3/??.svg',
    '../../../node_modules/flag-icons/flags/1x1/ch.svg',
  ],
  { query: '?raw', import: 'default', eager: true },
);

const viewBoxOf = (svg: string): [number, number] => {
  const [, , width, height] = /viewBox="([^"]+)"/.exec(svg)![1]!.split(' ').map(Number);
  return [width!, height!];
};

const textOf = (code: string): string => {
  const folder = code === 'CH' ? '1x1' : '4x3';
  return FILES[`../../../node_modules/flag-icons/flags/${folder}/${code.toLowerCase()}.svg`]!;
};

describe('flags', () => {
  it('are there for every country of the list', () => {
    const missing = COUNTRY_CODES.filter(
      (code) => flagValue(code) === null || flagFile(code) === null,
    );
    expect(missing).toEqual([]);
  });

  it('are none for a code that is no country', () => {
    for (const code of ['XX', 'ZZ', 'fi', '', 'FIN', null, undefined]) {
      expect(flagValue(code), String(code)).toBeNull();
      expect(flagRatio(code), String(code)).toBe(1);
    }
  });

  it('have the shape a style is told, once drawn at their size', () => {
    for (const code of COUNTRY_CODES) {
      const { text, width, height } = sizedFlag(code, textOf(code));
      const [boxWidth, boxHeight] = viewBoxOf(text);
      expect(width / height, code).toBeCloseTo(flagRatio(code), 2);
      expect(boxWidth / boxHeight, code).toBeCloseTo(flagRatio(code), 2);
      expect(text, code).toContain(`width="${width}" height="${height}"`);
    }
  });

  it('cut Nepal to its outline rather than padding it', () => {
    expect(viewBoxOf(nepal)).toEqual([640, 480]);
    expect(viewBoxOf(sizedFlag('NP', nepal).text)).toEqual([393, 480]);
  });
});
