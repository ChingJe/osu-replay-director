/** A load that follows another hands over what the studio says: its own state, or what is pending. */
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

const studio: StudioHere = {
  active: true,
  carryPosition: () => ({ time: 5, playing: false }),
  carryView: () => NEW_VIEW,
};

describe('what a load hands over', () => {
  it('takes what the studio says to carry', () => {
    expect(carryOver(studio, previous)).toEqual({
      video: { time: 5, playing: false },
      view: NEW_VIEW,
    });
  });

  it('hands over the earlier ones when the studio is not on the screen', () => {
    expect(carryOver(undefined, previous)).toEqual({ video: previous.video, view: OLD_VIEW });
    expect(carryOver({ ...studio, active: false }, previous)).toEqual({
      video: previous.video,
      view: OLD_VIEW,
    });
    expect(carryOver(undefined, null)).toEqual({});
  });
});
