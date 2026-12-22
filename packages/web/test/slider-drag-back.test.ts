/**
 * A drag of a range input that Esc takes back, or during which another project is put in, against
 * stand-ins for the page. The browser goes on with its own drag after that: it moves the input at
 * every pointer move and ends with a `change`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveHalfDone } from '../src/project/half-done.ts';
import { rangeControl } from '../src/ui/options-form.ts';
import { slider } from '../src/ui/slider.ts';
import { FakeElement, allOf, fireOnDocument, installFakeDom } from './fake-dom.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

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

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = tag === 'input' ? new FakeInput(tag) : new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
});
afterEach(() => {
  leaveHalfDone();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The pointer and the keys on the range input in `root`, as the browser tells of them. */
function handOn(root: HTMLElement) {
  const input = allOf(root as unknown as FakeElement, 'input')[0] as FakeInput;
  const fire = (type: string): void => {
    for (const listener of input.listeners.get(type) ?? []) {
      listener({ type, button: 0, pointerId: 1 } as never);
    }
  };
  const to = (value: number): void => {
    input.value = String(value);
    fire('input');
  };
  return {
    input,
    press: () => fire('pointerdown'),
    to,
    letGo: () => {
      fireOnDocument('pointerup', { pointerId: 1 });
      fire('change');
      vi.runAllTimers();
    },
    key: (value: number) => {
      to(value);
      fire('change');
    },
  };
}
const pressEscape = (): boolean => fireOnDocument('keydown', { code: 'Escape' });

/** A slider of the inspector: its value shows in the project while it is dragged. */
function volume() {
  const project = { ...wholeProject(), timeline: newTimeline(undefined, FACTS) };
  const state = newState(project);
  const commits: number[] = [];
  const root = rangeControl({
    label: 'Volume',
    name: 'volume',
    value: 0,
    min: -60,
    max: 12,
    step: 1,
    live: (volumeDb) => void state.previewEdit({ op: 'setMaster', patch: { volumeDb } }),
    cancel: () => void state.cancel(),
    commit: (value) => commits.push(value),
  });
  return { ...handOn(root), state, project, commits };
}

describe('a drag of a slider with a number', () => {
  it('is taken back by Esc, which nothing else hears, and writes nothing after that', () => {
    const { input, press, to, letGo, state, commits } = volume();
    press();
    to(-10);
    expect(state.dragging).toBe(true);
    expect(pressEscape()).toBe(true);
    expect(state.dragging).toBe(false);
    expect(input.value).toBe('0');
    to(-20);
    expect(input.value).toBe('0');
    expect(state.dragging).toBe(false);
    letGo();
    expect(commits).toEqual([]);
    expect(input.value).toBe('0');
  });

  it('writes nothing into another version opened under it', () => {
    const { input, press, to, letGo, state, project, commits } = volume();
    press();
    to(-10);
    state.reset({ ...project });
    to(-20);
    letGo();
    expect(state.dragging).toBe(false);
    expect(commits).toEqual([]);
    expect(input.value).toBe('0');
  });

  it('is taken back when the screen is taken down', () => {
    const { press, to, letGo, state, commits } = volume();
    press();
    to(-10);
    leaveHalfDone();
    expect(state.dragging).toBe(false);
    letGo();
    expect(commits).toEqual([]);
  });

  it('is kept when it is let go, and Esc is the studio’s again', () => {
    const { press, to, letGo, commits } = volume();
    press();
    to(-10);
    letGo();
    expect(commits).toEqual([-10]);
    expect(pressEscape()).toBe(false);
  });

  it('follows the keys and another drag after one that was taken back', () => {
    const { press, to, letGo, key, commits } = volume();
    press();
    to(-10);
    pressEscape();
    letGo();
    key(-1);
    press();
    to(-5);
    letGo();
    expect(commits).toEqual([-1, -5]);
  });

  it('follows the keys after a drag whose release told of no change', () => {
    const { press, to, key, commits } = volume();
    press();
    to(-10);
    pressEscape();
    fireOnDocument('pointerup', { pointerId: 1 });
    vi.runAllTimers();
    key(-1);
    expect(commits).toEqual([-1]);
  });
});

describe('a drag of a slider of a setting', () => {
  const setting = (blank?: string) => {
    const told: number[] = [];
    const commits: number[] = [];
    const root = slider({
      name: 'dim',
      label: 'Dim',
      min: 0,
      max: 100,
      step: 1,
      value: 40,
      ...(blank === undefined ? {} : { blank }),
      format: (value) => `${value}%`,
      onInput: (value) => told.push(value),
      onCommit: (value) => commits.push(value),
    });
    const output = allOf(root as unknown as FakeElement, 'output')[0]!;
    return { ...handOn(root), told, commits, output };
  };

  it('gives back the value from before, and keeps it at the release', () => {
    const { press, to, letGo, told, commits, output } = setting();
    press();
    to(70);
    pressEscape();
    to(90);
    letGo();
    expect(told).toEqual([70, 40]);
    expect(commits).toEqual([]);
    expect(output.textContent).toBe('40%');
  });

  it('says again that the values differ', () => {
    const { press, to, output } = setting('Mixed');
    press();
    to(70);
    expect(output.textContent).toBe('70%');
    pressEscape();
    expect(output.textContent).toBe('Mixed');
  });
});
