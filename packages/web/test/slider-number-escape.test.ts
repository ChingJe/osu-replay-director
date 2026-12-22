/**
 * Esc while the number beside a slider is dragged takes back what the drag showed: the slider and
 * what `live` wrote, down to the edit in progress of the thumbnail.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThumbnailElement } from '@ord/core';
import type { PropertiesConfig } from '../src/thumbnail/property-editor.ts';
import { editor, numberSlider } from '../src/thumbnail/property-editor.ts';
import { rangeControl } from '../src/ui/options-form.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

/** A field or a slider of the stand-in page: it has a value, as the real ones do. */
class FakeInput extends FakeElement {
  private typed: string | null = null;
  get value(): string {
    return this.typed ?? this.getAttribute('value') ?? '';
  }
  set value(value: string) {
    this.typed = value;
  }
  get valueAsNumber(): number {
    return Number(this.value);
  }
}

const page = new EventTarget();

beforeEach(() => {
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = tag === 'input' ? new FakeInput(tag) : new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  Object.assign(document, {
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
  });
});
afterEach(() => vi.unstubAllGlobals());

const send = (type: string, more: object): boolean =>
  page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), more));

/** Drags the number of the slider in `row` 50 pixels to the left, then presses Esc. */
function dragAndEscape(row: HTMLElement) {
  const [slider, field] = allOf(row as unknown as FakeElement, 'input') as FakeInput[];
  const press = { button: 0, clientX: 100, preventDefault: () => {} };
  for (const listener of field!.listeners.get('pointerdown') ?? []) listener(press as never);
  const keys = { shiftKey: false, altKey: false, ctrlKey: false, movementX: 0 };
  send('pointermove', { ...keys, clientX: 50 });
  send('pointermove', { ...keys, clientX: 0 });
  const dragged = slider!.value;
  send('keydown', { code: 'Escape' });
  return { slider: slider!, field: field!, dragged };
}

describe('Esc during a drag of the number beside a slider', () => {
  it('takes back the edit of the thumbnail and puts the slider back', () => {
    const state = newState(wholeProject(), FAILED);
    const element = { id: 'e', type: 'text', name: 'Text' } as ThumbnailElement;
    // As the thumbnail's workspace wires its properties to the state.
    const config = {
      current: () => element,
      preview: () =>
        state.preview({ thumbnail: { ...state.committed.thumbnail, styleHidden: true } }),
      finish: (label: string) => state.finish(label),
      cancel: () => void state.cancel(),
    } as unknown as PropertiesConfig;
    const row = numberSlider(
      editor(config, element),
      'Opacity',
      1,
      { min: 0, max: 1, step: 0.01, percent: true },
      () => ({}),
    );
    const { slider, field, dragged } = dragAndEscape(row);
    expect(dragged).not.toBe('1');
    expect(state.dragging).toBe(false);
    expect(slider.value).toBe('1');
    expect(field.value).toBe('100');
  });

  it('gives a slider with a preview of its own the value from before', () => {
    const shown: number[] = [];
    const row = rangeControl({
      label: 'Size',
      name: 'size',
      value: 50,
      min: 0,
      max: 100,
      step: 1,
      live: (value) => shown.push(value),
      commit: () => {},
    });
    const { slider } = dragAndEscape(row);
    expect(shown).toEqual([50, 33, 50]);
    expect(slider.value).toBe('50');
  });
});
