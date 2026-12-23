/** The line of a section about the website's data, in a panel that is drawn while a field is typed in. */
import { describe, expect, it } from 'vitest';
import type { WebsiteHint } from '../src/project/website-hint.ts';
import { HeldLines } from '../src/ui/website-line.ts';

const AUTO: WebsiteHint = { text: 'a', action: null, warning: false };
const OTHER: WebsiteHint = { text: 'b', action: 'retry', warning: true };

describe('the lines of a panel', () => {
  it('neither come, go nor change while a field is typed in', () => {
    const lines = new HeldLines();
    expect(lines.take('player one', AUTO, false)).toBe(AUTO);
    expect(lines.take('beatmap one', null, false)).toBeNull();
    expect(lines.take('player one', null, true)).toBe(AUTO);
    expect(lines.take('beatmap one', OTHER, true)).toBeNull();
    expect(lines.holding).toBe(true);
    lines.holding = false;
    expect(lines.take('player one', null, false)).toBeNull();
    expect(lines.take('beatmap one', OTHER, false)).toBe(OTHER);
    expect(lines.holding).toBe(false);
  });

  it('hold nothing back that says the same', () => {
    const lines = new HeldLines();
    lines.take('player one', AUTO, false);
    expect(lines.take('player one', { ...AUTO }, true)).toEqual(AUTO);
    expect(lines.holding).toBe(false);
  });

  it('are drawn as they are for another selection', () => {
    const lines = new HeldLines();
    lines.take('player one', AUTO, false);
    expect(lines.take('player two', OTHER, true)).toBe(OTHER);
  });
});
