/**
 * Keeping the field the user is in when the inspector is drawn again, with the page faked by
 * plain classes: a number field entered by Tab or a click and not typed in is given back with
 * all its text selected (the browser would not say so: a number field has no selection to read),
 * a field typed in keeps its text and its caret.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepTyping } from '../src/studio/panel/keep-typing.ts';

class FakeInput {
  type = 'number';
  isConnected = true;
  focused = false;
  selectedAll = false;
  range: [number, number] | null = null;
  selectionStart: number | null = null;
  selectionEnd: number | null = null;
  dataset: Record<string, string> = { field: 'pivot-y' };
  value: string;
  defaultValue: string;
  constructor(defaultValue: string) {
    this.defaultValue = defaultValue;
    this.value = defaultValue;
  }
  focus(): void {
    this.focused = true;
  }
  select(): void {
    this.selectedAll = true;
  }
  setSelectionRange(start: number, end: number): void {
    this.range = [start, end];
  }
}

beforeEach(() => {
  vi.stubGlobal('HTMLInputElement', FakeInput);
  vi.stubGlobal('HTMLTextAreaElement', class {});
  vi.stubGlobal('CSS', { escape: (text: string) => text });
});
afterEach(() => vi.unstubAllGlobals());

/** The field the user is in (gone from the page) and the one drawn in its place. */
function replaced(typed: FakeInput, drawn: FakeInput) {
  typed.isConnected = false;
  const body = { querySelector: () => drawn } as unknown as HTMLElement;
  keepTyping(typed as unknown as HTMLInputElement, body);
  return drawn;
}

describe('the field the user is in when the panel is drawn again', () => {
  it('has all its text selected when a number field was entered and not typed in', () => {
    const now = replaced(new FakeInput('480'), new FakeInput('480'));
    expect(now.focused).toBe(true);
    expect(now.selectedAll).toBe(true);
    expect(now.value).toBe('480');
  });

  it('keeps the focus, with the new value and all selected, when an untouched field changed meanwhile', () => {
    // The position, drawn with another value after the pivot's change.
    const now = replaced(new FakeInput('480'), new FakeInput('512'));
    expect(now.focused).toBe(true);
    expect(now.selectedAll).toBe(true);
    expect(now.value).toBe('512');
  });

  it('lets a field typed in go when its value changed to something else meanwhile', () => {
    const typed = new FakeInput('480');
    typed.value = '48';
    const now = replaced(typed, new FakeInput('512'));
    expect(now.focused).toBe(false);
    expect(now.value).toBe('512');
  });

  it('keeps what was typed in a number field, the caret after it', () => {
    const typed = new FakeInput('480');
    typed.value = '48';
    const now = replaced(typed, new FakeInput('480'));
    expect(now.focused).toBe(true);
    expect(now.selectedAll).toBe(false);
    expect(now.value).toBe('48');
  });

  it('gives a text field its own selection back', () => {
    const typed = new FakeInput('abc');
    typed.type = 'text';
    typed.selectionStart = 1;
    typed.selectionEnd = 2;
    const drawn = new FakeInput('abc');
    drawn.type = 'text';
    const now = replaced(typed, drawn);
    expect(now.range).toEqual([1, 2]);
    expect(now.selectedAll).toBe(false);
  });
});
