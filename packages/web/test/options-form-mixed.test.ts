/** A number option the selected clips differ in: whatever is typed into its blank field is written. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptionSpec, OptionValue } from '@ord/core';
import { optionRows } from '../src/ui/options-form.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

/** A field of the stand-in page: it has a value, as the real ones do. */
class FakeInput extends FakeElement {
  private typed: string | null = null;
  get value(): string {
    return this.typed ?? this.getAttribute('value') ?? '';
  }
  set value(value: string) {
    this.typed = value;
  }
  get valueAsNumber(): number {
    return this.value === '' ? Number.NaN : Number(this.value);
  }
}

beforeEach(() => {
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = tag === 'input' ? new FakeInput(tag) : new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
});
afterEach(() => vi.unstubAllGlobals());

const SIZE: OptionSpec = {
  kind: 'number',
  key: 'size',
  label: 'Size',
  default: 30,
  min: 10,
  max: 100,
  step: 1,
};

/** What typing `typed` into the blank field of the size writes. */
function typedIntoBlank(typed: string): [string, OptionValue][] {
  const written: [string, OptionValue][] = [];
  const [row] = optionRows(
    [SIZE],
    {},
    (key, value) => written.push([key, value]),
    null,
    [SIZE],
    undefined,
    new Set(['size']),
  );
  FakeElement.body.append(row as unknown as FakeElement);
  const field = allOf(FakeElement.body, 'input[type="number"]')[0] as FakeInput;
  expect(field.value).toBe('');
  field.value = typed;
  field.dispatch('change');
  return written;
}

describe('a number option that differs between the clips', () => {
  it('writes a value typed', () => {
    expect(typedIntoBlank('31')).toEqual([['size', 31]]);
  });

  it('writes the default value of the option', () => {
    expect(typedIntoBlank('30')).toEqual([['size', 30]]);
  });
});
