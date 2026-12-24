/** The line of a section about the website's data, in a panel that is drawn while a field is typed in. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebsiteHint } from '../src/project/website-hint.ts';
import { HeldLines, websiteLine } from '../src/ui/website-line.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

const AUTO: WebsiteHint = { text: 'a', tip: 'why a', action: null };
const OTHER: WebsiteHint = { text: 'b', tip: 'why b', action: 'retry' };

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

describe('the line on the page', () => {
  beforeEach(() => void installFakeDom());
  afterEach(() => vi.unstubAllGlobals());

  const drawn = (hint: WebsiteHint, retrying = false) => {
    const done: string[] = [];
    const line = websiteLine('clips', hint, {
      setUp: () => void done.push('setUp'),
      retry: () => void done.push('retry'),
      retrying,
    }) as unknown as FakeElement;
    return { line, done, mark: line.querySelector('.hint-mark')! };
  };

  it('explains itself on its mark, for the pointer, the keyboard and a screen reader', () => {
    const { mark, line } = drawn({ text: 'Short.', tip: 'One.\nTwo.', action: null });
    expect(mark.getAttribute('data-tip')).toBe('One.\nTwo.');
    expect(mark.tabIndex).toBe(0);
    expect(mark.getAttribute('role')).toBe('img');
    expect(mark.getAttribute('aria-label')).toBe('One.\nTwo.');
    expect(line.textContent).toBe('Short.');
    expect(line.querySelector('button')).toBeNull();
  });

  it('has the button that does something about it', () => {
    const setup = drawn({ text: 'Short.', tip: 'Why.', action: 'setup' });
    expect(setup.line.querySelector('button')!.textContent).toBe('Set up…');
    setup.line.querySelector('button')!.click();
    expect(setup.done).toEqual(['setUp']);
    const retry = drawn(OTHER);
    retry.line.querySelector('button')!.click();
    expect(retry.done).toEqual(['retry']);
  });

  it('keeps its button, which does nothing, while the website is asked again', () => {
    const { line, done } = drawn(OTHER, true);
    const button = line.querySelector('button')!;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    expect(done).toEqual([]);
  });
});
