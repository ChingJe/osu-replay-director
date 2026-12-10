/** A load that follows another before the studio put back what it was given hands that over again. */
import { describe, expect, it } from 'vitest';
import { carryOver } from '../src/play/resume-carry.ts';
import type { StudioHere } from '../src/play/resume-carry.ts';
import type { StudioView } from '../src/studio/control/studio-view.ts';

const OLD_VIEW = { marker: 'old' } as unknown as StudioView;
const NEW_VIEW = { marker: 'new' } as unknown as StudioView;
const previous = {
  time: 0,
  playing: false,
  speed: 1,
  hudHidden: false,
  studio: true,
  video: { time: 21_000, playing: true },
  view: OLD_VIEW,
};

const studio = (pending: { playhead: boolean; view: boolean }): StudioHere => ({
  active: true,
  playheadPending: pending.playhead,
  viewPending: pending.view,
  position: () => ({ time: 0, playing: false }),
  captureView: () => NEW_VIEW,
});

describe('what a load hands over', () => {
  it('takes the studio as it is when nothing is pending', () => {
    expect(carryOver(studio({ playhead: false, view: false }), previous)).toEqual({
      video: { time: 0, playing: false },
      view: NEW_VIEW,
    });
  });

  it('hands over the earlier position and view while they are pending', () => {
    expect(carryOver(studio({ playhead: true, view: true }), previous)).toEqual({
      video: previous.video,
      view: OLD_VIEW,
    });
  });

  it('decides the playhead and the view one by one', () => {
    expect(carryOver(studio({ playhead: true, view: false }), previous)).toEqual({
      video: previous.video,
      view: NEW_VIEW,
    });
  });

  it('hands over the earlier ones when the studio is not on the screen', () => {
    expect(carryOver(undefined, previous)).toEqual({ video: previous.video, view: OLD_VIEW });
    expect(carryOver(undefined, null)).toEqual({});
  });
});
