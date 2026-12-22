// Whether a change of the project only took back an edit in progress, so that nothing is written.
import { describe, expect, it } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { EditInProgress } from '../src/studio/versions/edit-in-progress.ts';

const project = (extra: Record<string, unknown> = {}): StudioProject =>
  ({ timeline: {}, scenes: {}, ...extra }) as unknown as StudioProject;

describe('an edit in progress', () => {
  it('is busy while a drag or a fit goes on, and a change after a drag that put the project back is taken back', () => {
    const written = project();
    const progress = new EditInProgress(written);
    expect(progress.settle(written, true, true)).toBe('busy');
    expect(progress.settle(written, false, false)).toBe('taken back');
    // The drag is over: the next change is one of the person's.
    expect(progress.settle(project(), false, false)).toBe('changed');
  });

  it('is a change when the drag ended on another project, or no drag came before', () => {
    const written = project();
    const progress = new EditInProgress(written);
    expect(progress.settle(written, false, false)).toBe('changed');
    progress.settle(written, true, true);
    expect(progress.settle(project({ timeline: { other: 1 } }), false, false)).toBe('changed');
  });

  it('is taken back when the first drag in a version that was just put in is', () => {
    const progress = new EditInProgress(project());
    const other = project();
    expect(progress.settle(other, true, false)).toBe('busy');
    expect(progress.settle(other, true, true)).toBe('busy');
    expect(progress.settle(other, false, false)).toBe('taken back');
  });

  it('is not a drag when only a fit went on', () => {
    const written = project();
    const progress = new EditInProgress(written);
    expect(progress.settle(written, true, false)).toBe('busy');
    expect(progress.settle(written, false, false)).toBe('changed');
  });
});
