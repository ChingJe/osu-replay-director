import { describe, expect, it } from 'vitest';
import { EditHistory } from '../src/project/history.ts';

describe('the step an undo would take back', () => {
  it('is none at the start', () => {
    expect(new EditHistory(0).undoStep).toBeNull();
  });

  it('stays the same when every state is changed without a step', () => {
    const history = new EditHistory(0);
    history.push(1, 'Add');
    const step = history.undoStep;
    history.mapAll((state) => state + 10);
    expect(history.undoStep).toBe(step);
    expect(history.current).toBe(11);
  });

  it('differs between two steps that have the same label', () => {
    const history = new EditHistory(0);
    history.push(1, 'Add');
    const first = history.undoStep;
    history.push(2, 'Add');
    expect(history.undoStep).not.toBe(first);
  });

  it('is the earlier one again after an undo, and none after the last', () => {
    const history = new EditHistory(0);
    history.push(1, 'Add');
    const first = history.undoStep;
    history.push(2, 'Add');
    history.undo();
    expect(history.undoStep).toBe(first);
    history.undo();
    expect(history.undoStep).toBeNull();
  });
});
