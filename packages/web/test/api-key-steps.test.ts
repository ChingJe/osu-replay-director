import { describe, expect, it } from 'vitest';
import {
  KEY_STEPS_LENGTH_MS,
  KEY_STEP_CAPTIONS,
  KEY_STEP_MS,
  drawKeySteps,
  keyStepAt,
  keyStepStillMs,
} from '../src/settings/api-key-steps.ts';
import type { KeyStepsColours } from '../src/settings/api-key-steps.ts';

const NAMES = [
  'ground',
  'panel',
  'raised',
  'line',
  'text',
  'textSoft',
  'bar',
  'fill',
  'fillHot',
  'onFill',
  'accent',
  'highlight',
  'success',
] as const;
const coloursOf = (set: string) =>
  Object.fromEntries(NAMES.map((name) => [name, `var(--${set}-${name})`])) as unknown as Record<
    (typeof NAMES)[number],
    string
  > satisfies KeyStepsColours;
const COLOURS = coloursOf('a');
/** The pointer looks the same in every theme. */
const POINTER = ['#ffffff', '#0c0c0e'];

const times = Array.from({ length: 171 }, (_, i) => (i * KEY_STEPS_LENGTH_MS) / 170);
const still = (step: number) => drawKeySteps(keyStepStillMs(step), COLOURS);

describe('the animation of the steps to an osu! API key', () => {
  it('has five steps of 3.4 seconds with these captions', () => {
    expect(KEY_STEP_MS).toBe(3400);
    expect(KEY_STEP_CAPTIONS).toEqual([
      'Click your picture, then Settings',
      'Under OAuth, press New OAuth Application',
      'Type any name and press Register application',
      'Press Show client secret and copy both',
      'Paste the id and the secret here',
    ]);
    expect([0, 3399, 3400, 13_600, 16_999, 17_000].map(keyStepAt)).toEqual([0, 0, 1, 4, 4, 4]);
  });

  it('draws the same picture for the same time and colours, at 440 by 240', () => {
    for (const time of times) {
      const picture = drawKeySteps(time, COLOURS);
      expect(picture).toBe(drawKeySteps(time, { ...COLOURS }));
      expect(picture).toContain('viewBox="0 0 440 240"');
      expect(picture).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('moves in every step', () => {
    for (const step of KEY_STEP_CAPTIONS.keys()) {
      const start = drawKeySteps(step * KEY_STEP_MS, COLOURS);
      expect(still(step), `step ${step + 1}`).not.toBe(start);
    }
  });

  it('closes every element it opens', () => {
    for (const time of times) {
      const open: string[] = [];
      for (const [, end, tag, own] of drawKeySteps(time, COLOURS).matchAll(
        /<(\/?)(\w+)[^>]*?(\/?)>/g,
      )) {
        if (end) expect(open.pop()).toBe(tag);
        else if (!own) open.push(tag!);
      }
      expect(open, `at ${time} ms`).toEqual([]);
    }
  });

  it('takes every colour from the ones given', () => {
    const drawn = new Set<string>();
    for (const time of times)
      for (const [, colour] of drawKeySteps(time, COLOURS).matchAll(/(?:fill|stroke)="([^"]*)"/g))
        drawn.add(colour!);
    drawn.delete('none');
    expect([...drawn].sort()).toEqual([...Object.values(COLOURS), ...POINTER].sort());
    const other = drawKeySteps(5000, coloursOf('b'));
    expect(other.replaceAll('var(--b-', 'var(--a-')).toBe(drawKeySteps(5000, COLOURS));
  });

  it('shows each step done in its still picture', () => {
    expect(still(0)).toContain('>Settings<');
    expect(still(0)).toContain('var(--a-highlight)');
    expect(still(1)).toContain('>New OAuth Application<');
    expect(still(2)).toContain('>my video tool<');
    expect(still(2)).toContain('>leave empty<');
    expect(still(3)).toContain('>example-secret<');
    expect(still(3)).toContain('>12345<');
    expect(still(4)).toContain('>Connected<');
    expect(still(4)).not.toContain('example-secret');
  });

  it('names no address and loads nothing', () => {
    for (const time of times) {
      const drawn = drawKeySteps(time, COLOURS).replace('xmlns="http://www.w3.org/2000/svg"', '');
      expect(drawn).not.toMatch(/https?:|localhost|<image|href|<script/);
    }
  });
});
