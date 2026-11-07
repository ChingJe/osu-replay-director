import { describe, expect, it } from 'vitest';
import { fieldName, fieldNames } from '../src/edit/ops/field-names.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { ok, refused, scenario } from './edit-ops-fixtures.ts';

// The history and the status line show the label of an edit, so it names a field as the user
// sees it, never by the name it has in the data.
describe('the names of fields in labels', () => {
  it('has a name for every field a panel can set', () => {
    expect(fieldName('fadeInMs')).toBe('fade in');
    expect(fieldName('gainDb')).toBe('gain');
    expect(fieldName('opacity')).toBe('opacity');
    expect(fieldName('volumeDb')).toBe('volume');
    expect(fieldNames(['fadeInMs', 'fadeOutMs'])).toBe('fade in, fade out');
    // A field without a name is shown as it is rather than hidden.
    expect(fieldName('somethingNew')).toBe('somethingNew');
  });

  it('are used by the labels of clip, track, property and master edits', () => {
    const clip = (patch: object): TimelineEdit =>
      ({ op: 'setClip', clip: 'pa1', patch, alone: false }) as TimelineEdit;
    expect(ok(scenario(), clip({ gainDb: -3 })).label).toBe('Set gain of ‘Game audio’');
    expect(ok(scenario(), clip({ fadeInMs: 500, fadeOutMs: 500 })).label).toBe(
      'Set fade in, fade out of ‘Game audio’',
    );
    const track: TimelineEdit = { op: 'setTrack', track: 'game', patch: { volumeDb: -6 } };
    expect(ok(scenario(), track).label).toBe('Set volume of A1');
    const property: TimelineEdit = {
      op: 'setProperty',
      clip: 'e1',
      property: 'opacity',
      at: null,
      value: 0.5,
    };
    expect(ok(scenario(), property).label).toBe('Set opacity of ‘text’');
    const master: TimelineEdit = { op: 'setMaster', patch: { normalize: false } };
    expect(ok(scenario(), master).label).toBe('Set master normalization');
  });

  it('are used by the refusals too', () => {
    const clip: TimelineEdit = {
      op: 'setClip',
      clip: 'e1',
      patch: { gainDb: 3 },
      alone: false,
    };
    expect(refused(scenario(), clip)).toContain('has no gain');
    const bad: TimelineEdit = {
      op: 'setClip',
      clip: 'e1',
      patch: { fadeInMs: -5 },
      alone: false,
    };
    expect(refused(scenario(), bad)).toContain('Not a valid fade in');
  });
});
