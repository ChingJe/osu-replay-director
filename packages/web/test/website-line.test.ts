/** The line of a section about the website's data, in a panel that is drawn while a field is typed in. */
import { describe, expect, it } from 'vitest';
import type { WebsiteHint } from '../src/project/website-hint.ts';
import { HeldLines } from '../src/ui/website-line.ts';

const AUTO: WebsiteHint = { text: 'a', action: null, warning: false };
const OTHER: WebsiteHint = { text: 'b', action: 'retry', warning: true };

describe('the lines of a panel', () => {
  it('neither come, go nor change while a field is typed in', () => {
    const lines = new HeldLines();
    lines.start(0);
    expect(lines.take('player one', () => AUTO, false)).toBe(AUTO);
    expect(lines.take('beatmap one', () => null, false)).toBeNull();
    for (const drawing of [1, 2]) {
      lines.start(drawing);
      expect(lines.take('player one', () => null, true)).toBe(AUTO);
      expect(lines.take('beatmap one', () => OTHER, true)).toBeNull();
      expect(lines.outdated(drawing)).toBe(true);
    }
    lines.start(3);
    expect(lines.take('player one', () => null, false)).toBeNull();
    expect(lines.take('beatmap one', () => OTHER, false)).toBe(OTHER);
    expect(lines.outdated(3)).toBe(false);
  });

  it('are out of date once one would say something else', () => {
    const lines = new HeldLines();
    let hint: WebsiteHint | null = AUTO;
    lines.start(0);
    lines.take('player one', () => hint, false);
    hint = { ...AUTO };
    expect(lines.outdated(1)).toBe(false);
    hint = OTHER;
    expect(lines.outdated(2)).toBe(true);
    hint = { ...AUTO };
    expect(lines.outdated(3)).toBe(false);
  });

  it('are not out of date for a line that is not drawn any more', () => {
    const lines = new HeldLines();
    let hint = AUTO;
    lines.start(0);
    lines.take('player one', () => hint, false);
    lines.start(0);
    hint = OTHER;
    expect(lines.outdated(1)).toBe(false);
  });

  it('are drawn as they are for another selection', () => {
    const lines = new HeldLines();
    lines.start(0);
    lines.take('player one', () => AUTO, false);
    lines.start(0);
    expect(lines.take('player two', () => OTHER, true)).toBe(OTHER);
  });
});
