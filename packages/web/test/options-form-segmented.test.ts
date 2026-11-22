/**
 * Which choices the options form shows side by side as a segmented control: a few short ones.
 * Longer labels would spill out of the inspector's narrow column, so they are a select.
 */
import { describe, expect, it } from 'vitest';
import { isSegmented } from '../src/ui/options-form.ts';

describe('a segmented control for a choice', () => {
  it('is used for up to three short labels', () => {
    expect(isSegmented(['Left', 'Right'])).toBe(true);
    expect(isSegmented(['Filled', 'Outline', 'Off'])).toBe(true);
  });

  it('is not used for more than three choices', () => {
    expect(isSegmented(['a', 'b', 'c', 'd'])).toBe(false);
  });

  it('is not used when the labels together are too long for the column', () => {
    expect(isSegmented(['Beatmap picture', 'Custom image'])).toBe(false);
    expect(isSegmented(['Very long label', 'Another long one', 'Third'])).toBe(false);
  });
});
