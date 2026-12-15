// The refusal of a change that reaches a locked track: only a locked video track counts.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, VideoTrack } from '@ord/core/edit';
import { refuseLockedTrack } from '../src/project/locked-track.ts';

const track = (id: string, locked: boolean): VideoTrack => ({ id, locked, clips: [] }) as never;
const timeline = (...video: VideoTrack[]): Pick<EditTimeline, 'video'> => ({ video });

describe('refuseLockedTrack', () => {
  it('says the text when a locked track is reached', () => {
    const tracks = timeline(track('a', false), track('b', true));
    expect(refuseLockedTrack(tracks, (entry) => entry.id === 'b', 'No')).toBe('No');
  });

  it('lets a change through that reaches only tracks that are not locked', () => {
    const tracks = timeline(track('a', false), track('b', true));
    expect(refuseLockedTrack(tracks, (entry) => entry.id === 'a', 'No')).toBeNull();
  });

  it('lets a change through that reaches no track', () => {
    const tracks = timeline(track('a', true));
    expect(refuseLockedTrack(tracks, () => false, 'No')).toBeNull();
    expect(refuseLockedTrack(timeline(), () => true, 'No')).toBeNull();
  });
});
