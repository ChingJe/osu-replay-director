/** The countries a player value can be chosen from: capital letters as stored, every one once, Anguilla's among them. */
import { COUNTRY_CODES } from '../src/country-codes.ts';
import { describe, expect, it } from 'vitest';
import { checkPlayerOverrides } from '../src/styles/player-overrides.ts';

describe('the country list', () => {
  it('is in capitals, so that each code is one a clip can store', () => {
    for (const code of COUNTRY_CODES) {
      expect(() => checkPlayerOverrides({ country: code }, 'player'), code).not.toThrow();
    }
  });

  it('lists each code once and includes the small territories', () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    // Anguilla's code is looked up by its lower-case form here, as the list is kept.
    for (const code of ['fi', 'jp', 'ai', 'xk'])
      expect(COUNTRY_CODES).toContain(code.toUpperCase());
  });
});
