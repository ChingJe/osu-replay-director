import { describe, expect, it } from 'vitest';
import type { PlaceNotes } from '@ord/core/edit';
import { placedMessage } from '../src/studio/place-notice.ts';

const PLAIN: PlaceNotes = {
  where: ['V5 (new track)'],
  pointedBusy: false,
  trimmedAtMax: false,
  skippedSounds: [],
  soundClips: 0,
  cardExtended: null,
  cardKept: null,
};

describe('the notice after a file was placed', () => {
  it('says nothing for a plain placing', () => {
    expect(placedMessage('clip.mp4', PLAIN, 32)).toBeNull();
  });

  it('says where the results card now ends', () => {
    expect(
      placedMessage(
        'clip.mp4',
        { ...PLAIN, cardExtended: { scene: 'results', from: 79_000, to: 572_000 } },
        32,
      ),
    ).toEqual({
      text: 'Placed ‘clip.mp4’ · the results card now lasts until 9:32',
      kind: 'info',
    });
  });

  it('warns when the card could not follow, a sound track did not fit or the clip was cut', () => {
    const cardKept = placedMessage('a', { ...PLAIN, cardKept: 'V3 is locked' }, 32)!;
    expect(cardKept.kind).toBe('warning');
    expect(cardKept.text).toContain('could not be lengthened: V3 is locked');
    const skipped = placedMessage('a', { ...PLAIN, skippedSounds: [1], soundClips: 1 }, 32)!;
    expect(skipped.kind).toBe('warning');
    expect(skipped.text).toContain('sound track 2 was not added: a project has at most 32');
    expect(skipped.text).not.toContain('muted');
    expect(placedMessage('a', { ...PLAIN, skippedSounds: [0, 1] }, 32)!.text).toContain(
      'so the video is muted',
    );
    expect(placedMessage('a', { ...PLAIN, trimmedAtMax: true }, 32)!.text).toContain(
      'cut at the longest video, 6 hours',
    );
    expect(placedMessage('a', { ...PLAIN, pointedBusy: true, where: ['V4'] }, 32)!.text).toContain(
      'it went on V4',
    );
  });
});
