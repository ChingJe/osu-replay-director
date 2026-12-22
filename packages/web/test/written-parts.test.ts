import { describe, expect, it } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { WrittenParts } from '../src/studio/versions/written-parts.ts';

const OPENED = { timeline: {}, scenes: {}, loudness: null } as unknown as StudioProject;
const EDITED = { ...OPENED, layoutPresetId: 'edited' };
const LOUDNESS = { key: 'mix', lufs: -14, peak: 0.5 };
const FITTED = { timeline: { clockRate: 2 } } as unknown as Partial<StudioProject>;

describe('the parts of a project that are not written', () => {
  it('are none for the project as opened, and for one made of the same fields', () => {
    const parts = new WrittenParts(OPENED);
    expect(parts.unwritten(OPENED)).toBeNull();
    expect(parts.unwritten({ ...OPENED })).toBeNull();
  });

  it('are what differs from the last write, an edit before a measure', () => {
    const parts = new WrittenParts(OPENED);
    expect(parts.unwritten({ ...OPENED, loudness: LOUDNESS })).toBe('measured');
    expect(parts.unwritten({ ...EDITED, loudness: LOUDNESS })).toBe('edited');
    parts.wrote(EDITED);
    expect(parts.unwritten(EDITED)).toBeNull();
    expect(parts.unwritten(OPENED)).toBe('edited');
  });

  it('stay the same through a fit', () => {
    const parts = new WrittenParts(OPENED);
    parts.fitted(OPENED, { ...OPENED, ...FITTED });
    expect(parts.unwritten({ ...OPENED, ...FITTED })).toBeNull();
    const measured = { ...OPENED, ...FITTED, loudness: LOUDNESS };
    parts.fitted(measured, { ...measured, ...FITTED });
    expect(parts.unwritten({ ...measured, ...FITTED })).toBe('measured');
    const edited = { ...measured, ...EDITED };
    parts.fitted(edited, { ...edited, timeline: OPENED.timeline });
    expect(parts.unwritten({ ...edited, timeline: OPENED.timeline })).toBe('edited');
  });
});
