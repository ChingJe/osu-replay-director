/** `Compare with…` in the studio's header: on a project of one play only. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioChange, StudioState } from '../src/project/studio-state.ts';
import { CompareButton } from '../src/studio/versions/compare-button.ts';
import { second } from '../../core/test/two-plays-fixtures.ts';
import { installFakeDom } from './fake-dom.ts';
import { newTimeline } from './project-fixtures.ts';

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function stateOf(timeline: EditTimeline) {
  const listeners = new Set<(change: StudioChange) => void>();
  const state = {
    timeline,
    subscribe: (listener: (change: StudioChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const become = (next: EditTimeline): void => {
    state.timeline = next;
    for (const listener of listeners) listener('project');
  };
  return { state: state as unknown as StudioState, become, listeners };
}

it('asks for the other replay, and is hidden while the project has two plays', () => {
  const alone = newTimeline();
  const both = { ...alone, others: second(0, 60_000) };
  const { state, become, listeners } = stateOf(alone);
  const compare = vi.fn();
  const made = new CompareButton(state, compare);
  const button = made.element.querySelector('button')!;
  expect(button.textContent).toBe('Compare with…');
  expect(made.element.hidden).toBe(false);
  button.click();
  expect(compare).toHaveBeenCalledOnce();
  become(both);
  expect(made.element.hidden).toBe(true);
  become(alone);
  expect(made.element.hidden).toBe(false);
  made.dispose();
  expect(listeners.size).toBe(0);
  expect(new CompareButton(stateOf(both).state, compare).element.hidden).toBe(true);
});
