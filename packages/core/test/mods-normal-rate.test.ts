/**
 * The clock rate a play's speed mod has when it is not set to a rate of its own: what a text that
 * writes the speed compares the play's rate with.
 */
import { describe, expect, it } from 'vitest';
import { clockRate, normalClockRate } from '../src/mods.ts';
import type { AppliedMod } from '../src/mods.ts';

const mod = (acronym: string, speed?: number): AppliedMod =>
  speed === undefined ? { acronym } : { acronym, settings: { speed_change: speed } };

describe('the normal clock rate of a play', () => {
  it('is 1.5 with Double Time or Nightcore and 0.75 with Half Time or Daycore, set or not', () => {
    for (const acronym of ['DT', 'NC']) {
      expect(normalClockRate([mod(acronym)])).toBe(1.5);
      expect(normalClockRate([mod(acronym, 1.3)])).toBe(1.5);
    }
    for (const acronym of ['HT', 'DC']) {
      expect(normalClockRate([mod(acronym)])).toBe(0.75);
      expect(normalClockRate([mod(acronym, 0.6)])).toBe(0.75);
    }
  });

  it('is 1 without a speed mod, and follows the first speed mod as the clock does', () => {
    expect(normalClockRate([])).toBe(1);
    expect(normalClockRate([mod('HD'), mod('HR')])).toBe(1);
    expect(normalClockRate([mod('hd'), mod('ht', 0.6)])).toBe(0.75);
    expect(normalClockRate([mod('DT'), mod('HT')])).toBe(1.5);
  });

  it('equals the clock rate exactly when the speed mod is not set to a rate of its own', () => {
    for (const list of [
      [mod('DT')],
      [mod('DT', 1.5)],
      [mod('HT', 0.75)],
      // A lazer replay stores the rate as a double; the clock rounds it to hundredths.
      [mod('DT', 1.4999999)],
      [mod('DT', 1.5000001)],
      [mod('HT', 0.7500001)],
      [mod('HT', 0.7499999)],
      [mod('HD')],
      [],
    ]) {
      expect(clockRate(list)).toBe(normalClockRate(list));
    }
    for (const list of [
      [mod('DT', 1.3)],
      [mod('NC', 1.25)],
      [mod('HT', 0.6)],
      [mod('DT', 1.49)],
      [mod('DT', 1.51)],
      [mod('HT', 0.74)],
      [mod('HT', 0.76)],
    ]) {
      expect(clockRate(list)).not.toBe(normalClockRate(list));
    }
  });
});
