import { describe, expect, it } from 'vitest';
import type { PlaceNotes } from '@ord/core/edit';
import { placedMessage } from '../src/studio/library/place-notice.ts';

const PLAIN: PlaceNotes = {
  where: ['V5 (new track)'],
  pointedBusy: false,
  trimmedAtMax: false,
  skippedSounds: [],
  soundClips: 0,
};

describe('the notice after a file was placed', () => {
  it('says nothing for a plain placing', () => {
    expect(placedMessage('clip.mp4', PLAIN, 32, null)).toBeNull();
  });

  it('says how long the video is when the file made it longer', () => {
    expect(placedMessage('clip.mp4', PLAIN, 32, 572_000)).toEqual({
      text: 'Placed ‘clip.mp4’ · the video is now 9:32 long',
      kind: 'info',
    });
  });

  it('warns when a sound track did not fit, and says when the clip was cut or moved', () => {
    const skipped = placedMessage('a', { ...PLAIN, skippedSounds: [1], soundClips: 1 }, 32, null)!;
    expect(skipped.kind).toBe('warning');
    expect(skipped.text).toContain('sound track 2 was not added: a project has at most 32');
    expect(skipped.text).not.toContain('muted');
    expect(placedMessage('a', { ...PLAIN, skippedSounds: [0, 1] }, 32, null)!.text).toContain(
      'so the video is muted',
    );
    expect(placedMessage('a', { ...PLAIN, trimmedAtMax: true }, 32, null)!.text).toContain(
      'cut at the longest video, 6 hours',
    );
    expect(
      placedMessage('a', { ...PLAIN, pointedBusy: true, where: ['V4'] }, 32, null)!.text,
    ).toContain('it went on V4');
  });
});
