/**
 * The list of what is half done: it is dropped before anything hears of another version, and left
 * when the studio is taken down.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdHalfDone } from '../src/project/half-done.ts';
import { Studio } from '../src/studio/studio.ts';
import { installFakeDom } from './fake-dom.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

afterEach(() => vi.unstubAllGlobals());

describe('something half done', () => {
  it('is dropped before anything is told of another version', () => {
    const project = { ...wholeProject(), timeline: newTimeline(undefined, FACTS) };
    const state = newState(project);
    const order: string[] = [];
    state.subscribe(() => order.push('told'));
    holdHalfDone({ drop: () => order.push('dropped'), leave: () => {} });
    state.reset({ ...project });
    expect(order[0]).toBe('dropped');
    expect(order).toContain('told');
  });

  it('is left when the studio is taken down', () => {
    installFakeDom();
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const leave = vi.fn();
    holdHalfDone({ drop: () => {}, leave });
    // Stands for every part of the studio: each property of it is itself, a call does nothing.
    const part: object = new Proxy(() => {}, { get: () => part, apply: () => undefined });
    Studio.prototype.destroy.call(part as Studio);
    expect(leave).toHaveBeenCalledOnce();
  });
});
