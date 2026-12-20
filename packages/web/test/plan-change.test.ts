import { describe, expect, it } from 'vitest';
import { planChange } from '../src/studio/preview/plan-change.ts';
import type { MadeFrom } from '../src/studio/preview/plan-change.ts';

type Made = MadeFrom<{ id: string }, { name: string }>;

const view = { name: 'results' };
const data = { id: 'data' };
const made: Made = {
  parts: 'a,b',
  look: 'look',
  scenes: null,
  views: new Map(),
  result: { score: 1 },
};

describe('what the preview’s frame renderer needs when the project changes', () => {
  it('is nothing for the same parts, scenes and views', () => {
    expect(planChange(made, { ...made })).toBe('none');
  });

  it('is a renderer for the first project', () => {
    expect(planChange(null, made)).toBe('all');
  });

  it('is to take the data and the views in place when they come after the renderer, which is not to start over', () => {
    expect(planChange(made, { ...made, scenes: data })).toBe('scenes');
    expect(planChange(made, { ...made, views: new Map([['k', view]]) })).toBe('scenes');
    const withData: Made = { ...made, scenes: data, views: new Map([['k', view]]) };
    // Another view of a look that changed, with the data the same.
    expect(planChange(withData, { ...withData, views: new Map([['k', { name: 'new' }]]) })).toBe(
      'scenes',
    );
  });

  it('is a new renderer for a change of the parts, the look or the result', () => {
    expect(planChange(made, { ...made, parts: 'a' })).toBe('all');
    expect(planChange(made, { ...made, look: 'other' })).toBe('all');
    expect(planChange(made, { ...made, result: { score: 2 } })).toBe('all');
  });

  it('is to take other scene data than the one it has in place (a board answered late), which is not to start over', () => {
    const withData: Made = { ...made, scenes: data };
    expect(planChange(withData, { ...withData, scenes: { id: 'other' } })).toBe('scenes');
    expect(planChange(withData, { ...withData, scenes: null })).toBe('scenes');
  });
});
