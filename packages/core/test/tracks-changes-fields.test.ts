// "Modified from <layout preset>" compares every field a saved element clip has: a change of any
// one of them (the skin of its mod icons included) is told, so a field added to saved clips later
// is not skipped by a comparison that lists fields by hand.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { tracksChange } from '../src/layout-presets/tracks-changes.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';
import { TRACKS_CONTEXT } from './tracks-context.ts';

const SAVED_SKIN = 'imported:Mine';

function tracksOf(change: (timeline: EditTimeline) => void = () => {}): LayoutPresetTracks {
  const timeline = projectOf(PROJECT_TRACKS);
  ((timeline.video.find((t) => t.id === 'pp') as VideoTrack).clips[0] as ElementClip).skinId =
    SAVED_SKIN;
  change(timeline);
  return layoutPresetTracksOf(timeline, 20, (id) => (id === SAVED_SKIN ? 'Mine' : 'Other'));
}

/** The saved pp clip of `tracks`. */
function clipIn(tracks: LayoutPresetTracks): LayoutPresetElementClip {
  const track = tracks.video.find((entry) => 'clips' in entry && entry.id === 'pp')!;
  return (track as { clips: LayoutPresetElementClip[] }).clips[0]!;
}

describe('the comparison of saved element clips', () => {
  it('finds no change in the same tracks', () => {
    expect(tracksChange(tracksOf(), tracksOf(), TRACKS_CONTEXT)).toBeNull();
  });

  it('tells a change of the skin of the mod icons, to another skin and to text badges', () => {
    const was = tracksOf();
    const other = tracksOf((t) => {
      ((t.video.find((x) => x.id === 'pp') as VideoTrack).clips[0] as ElementClip).skinId =
        'imported:Else';
    });
    expect(tracksChange(was, other, TRACKS_CONTEXT)).toBe('1 track changed');
    const none = tracksOf((t) => {
      delete ((t.video.find((x) => x.id === 'pp') as VideoTrack).clips[0] as ElementClip).skinId;
    });
    expect(tracksChange(was, none, TRACKS_CONTEXT)).toBe('1 track changed');
  });

  it('is changed by every saved field of a clip but its id and its timing', () => {
    const base = tracksOf();
    const fields = Object.keys(clipIn(base)).filter((key) => key !== 'id' && key !== 'timing');
    expect(fields).toContain('skinName');
    for (const field of fields) {
      const now = structuredClone(base);
      const clip = clipIn(now) as unknown as Record<string, unknown>;
      // A value no clip has, in the shape of the field's own.
      const value = clip[field];
      clip[field] =
        typeof value === 'string'
          ? `${value}*`
          : typeof value === 'number'
            ? value + 1
            : typeof value === 'boolean'
              ? !value
              : { changed: true };
      expect(tracksChange(base, now, TRACKS_CONTEXT), field).not.toBeNull();
    }
  });
});
