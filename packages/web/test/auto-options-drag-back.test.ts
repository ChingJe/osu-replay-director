/**
 * A drag of a slider of the natural cursor's panel, which changes the project's Auto play: Esc, or
 * another version opened under it, against stand-ins for the page. The browser goes on with its own
 * drag after that: it moves the input at every pointer move and ends with a `change`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATURAL_PRESETS, builtinSceneLooks } from '@ord/core';
import { AutoCommit } from '../src/play/auto-commit.ts';
import { AutoOptions } from '../src/play/auto-options.ts';
import { withProjectAuto } from '../src/play/project-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';
import { leaveHalfDone } from '../src/project/half-done.ts';
import { FakeElement, allOf, fireOnDocument, installFakeDom } from './fake-dom.ts';
import { loadProject, newState } from './project-fixtures.ts';

const AUTO = DEFAULT_PREFS.auto;
const BETWEEN_STEPS: AutoSettings = {
  ...AUTO,
  naturalPreset: 'players',
  cursor: { ...AUTO.cursor, tuning: NATURAL_PRESETS.players },
};

class FakeInput extends FakeElement {
  private typed: string | null = null;
  get value(): string {
    return this.typed ?? this.getAttribute('value') ?? '';
  }
  set value(value: string) {
    this.typed = value;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  vi.stubGlobal('window', globalThis);
  document.createElement = ((tag: string) => {
    const made = tag === 'input' ? new FakeInput(tag) : new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
});
afterEach(async () => {
  leaveHalfDone();
  await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Auto's options on a project, joined as the playback screen joins them. */
async function panel(auto: AutoSettings = AUTO, option = 'anticipation') {
  const projectWith = (its: AutoSettings) => ({
    ...loadProject('k', builtinSceneLooks()),
    auto: its,
  });
  const state = newState(projectWith(auto));
  const commits = new AutoCommit(() => state);
  const generate = vi.fn(() => Promise.resolve([]));
  const options = new AutoOptions({
    settings: auto,
    generator: { generate } as never,
    onChange: (auto) => commits.set(auto),
    onDrag: (auto) => commits.drag(auto),
    onMods: () => {},
    picker: {} as never,
    onFrames: () => {},
    onPanel: () => {},
  });
  state.subscribe((change) => {
    if (change !== 'project') return;
    queueMicrotask(() =>
      options.apply(withProjectAuto({ replay: null } as never, state.project).auto),
    );
  });
  const host = options.host as unknown as FakeElement;
  FakeElement.body.append(host);
  options.setOpen(true);
  const input = allOf(host, `[data-option="${option}"]`)[0] as FakeInput;
  input.focus();
  const fire = async (type: string): Promise<void> => {
    for (const listener of input.listeners.get(type) ?? []) {
      listener({ type, button: 0, pointerId: 1 } as never);
    }
    await vi.advanceTimersByTimeAsync(0);
  };
  const to = async (value: number): Promise<void> => {
    input.value = String(value);
    await fire('input');
  };
  return {
    state,
    input,
    options,
    generate,
    projectWith,
    was: input.value,
    press: () => fire('pointerdown'),
    to,
    key: async (value: number) => {
      await to(value);
      await fire('change');
    },
    undo: async () => {
      state.undo();
      await vi.advanceTimersByTimeAsync(0);
    },
    letGo: async () => {
      fireOnDocument('pointerup', { pointerId: 1 });
      await fire('change');
    },
    isOpen: () => host.hasAttribute('data-open'),
  };
}
const pressEscape = async (): Promise<boolean> => {
  const taken = fireOnDocument('keydown', { code: 'Escape', key: 'Escape' });
  await vi.advanceTimersByTimeAsync(0);
  return taken;
};

describe('a drag of a slider of the natural cursor’s options', () => {
  it('is taken back by Esc: no step, the values from before, and the panel still open', async () => {
    const { state, input, options, was, press, to, letGo, isOpen } = await panel();
    await press();
    await to(900);
    expect(options.current).not.toEqual(AUTO);
    expect(await pressEscape()).toBe(true);
    expect(input.value).toBe(was);
    await to(950);
    expect(input.value).toBe(was);
    await letGo();
    expect(options.current).toEqual(AUTO);
    expect(state.project.auto).toEqual(AUTO);
    expect(state.undoLabel).toBeNull();
    expect(state.redoLabel).toBeNull();
    expect(isOpen()).toBe(true);
  });

  it('is one step when it is let go, however long it took', async () => {
    const { state, press, to, letGo, generate } = await panel();
    await press();
    await to(700);
    await vi.advanceTimersByTimeAsync(5000);
    await to(900);
    await vi.advanceTimersByTimeAsync(5000);
    const shown = state.project.auto;
    const made = generate.mock.calls.length;
    await letGo();
    await vi.advanceTimersByTimeAsync(5000);
    expect(state.committed.auto).toEqual(shown);
    expect(generate).toHaveBeenCalledTimes(made);
    state.undo();
    expect(state.committed.auto).toEqual(AUTO);
    expect(state.undoLabel).toBeNull();
  });

  it('is no step when it is let go where it was', async () => {
    const { state, was, press, to, letGo } = await panel();
    await press();
    await to(900);
    await to(Number(was));
    await letGo();
    expect(state.dragging).toBe(false);
    expect(state.committed.auto).toEqual(AUTO);
    expect(state.undoLabel).toBeNull();
  });

  it('is no step when the thumb was only pressed, and what was undone can still be redone', async () => {
    const { state, press, key, undo, letGo } = await panel();
    await key(600);
    await undo();
    const { step } = state;
    await press();
    await letGo();
    expect(state.step).toBe(step);
    expect(state.redoLabel).toBe('Auto cursor');
  });

  it('leaves a value the slider’s steps cannot hold as it was when it is let go where it began', async () => {
    const { state, options, was, press, to, letGo } = await panel(BETWEEN_STEPS, 'jumpArc');
    await press();
    await letGo();
    expect(options.current).toEqual(BETWEEN_STEPS);
    await press();
    await to(900);
    await to(Number(was));
    await letGo();
    expect(options.current).toEqual(BETWEEN_STEPS);
    expect(state.project.auto).toEqual(BETWEEN_STEPS);
    expect(state.undoLabel).toBeNull();
  });

  it('is a step of its own beside another a moment before, where held keys make one', async () => {
    const { state, press, to, key, undo, letGo } = await panel();
    const drag = async (value: number): Promise<void> => {
      await press();
      await to(value);
      await letGo();
    };
    await drag(600);
    const first = state.committed.auto;
    await drag(700);
    const second = state.committed.auto;
    await key(701);
    await key(702);
    await undo();
    expect(state.committed.auto).toEqual(second);
    await undo();
    expect(state.committed.auto).toEqual(first);
    await undo();
    expect(state.committed.auto).toEqual(AUTO);
  });

  it('keeps the step made just before it when Esc takes it back', async () => {
    const { state, press, to, key, letGo } = await panel();
    await key(600);
    const before = state.committed.auto;
    await press();
    await to(900);
    await pressEscape();
    await letGo();
    expect(state.committed.auto).toEqual(before);
    state.undo();
    expect(state.committed.auto).toEqual(AUTO);
    expect(state.undoLabel).toBeNull();
  });

  it('writes nothing into a version opened under it, and shows what that one has', async () => {
    const { state, input, projectWith, options, press, to, key, letGo } = await panel();
    await key(300);
    const other = projectWith(state.committed.auto!);
    await key(600);
    await press();
    await to(900);
    state.reset(other);
    await vi.advanceTimersByTimeAsync(0);
    await to(950);
    expect(input.value).toBe('300');
    await letGo();
    expect(input.value).toBe('300');
    expect(state.project.auto).toEqual(other.auto);
    expect(options.current).toEqual(other.auto);
    expect(state.undoLabel).toBeNull();
  });

  it('is taken back when the screen is taken down', async () => {
    const { state, press, to, letGo } = await panel();
    await press();
    await to(900);
    leaveHalfDone();
    await letGo();
    expect(state.project.auto).toEqual(AUTO);
    expect(state.undoLabel).toBeNull();
  });
});
