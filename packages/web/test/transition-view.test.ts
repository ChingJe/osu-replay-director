/** What the timeline and the Inspector say about a transition. */
import { describe, expect, it } from 'vitest';
import {
  heldNotes,
  findWindow,
  transitionTip,
  windowsOf,
} from '../src/studio/timeline/transition-view.ts';
import { newTimeline } from './project-fixtures.ts';

const FRAME = 1000 / 60;

describe('what a transition says', () => {
  it('finds the windows of the default project’s transitions', () => {
    const timeline = newTimeline();
    const cards = timeline.video.find((track) => track.id === 'cards')!;
    const windows = windowsOf(timeline, cards, FRAME);
    expect(windows.map((w) => [w.transition.kind, Math.round(w.end - w.start), w.plays])).toEqual([
      ['dipToBlack', 500, true],
      ['crossDissolve', 1000, true],
      ['crossDissolve', 1000, true],
      ['dipToBlack', 1000, true],
    ]);
    const found = findWindow(timeline, cards.transitions[1]!.id, FRAME);
    expect(found?.trackIndex).toBe(timeline.video.indexOf(cards));
  });

  it('says what is held where a clip has no source left, and nothing when none is', () => {
    const timeline = newTimeline();
    const background = timeline.video.find((track) => track.id === 'background')!;
    const [join] = windowsOf(timeline, background, FRAME);
    // A background is a still picture: it holds nothing.
    expect(heldNotes(join!)).toEqual([]);
    const playfield = timeline.video.find((track) => track.id === 'playfield')!;
    const cards = timeline.video.find((track) => track.id === 'cards')!;
    // A cross dissolve over the cut from the play into a card: the replay has nothing after its end,
    // and a card has nothing before its start.
    const play = playfield.clips[0]!;
    const results = cards.clips.find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
    const joined = {
      ...join!,
      left: play,
      right: results,
      held: { left: 400, right: 600 },
    };
    expect(heldNotes(joined)).toEqual([
      'Holds the last frame for 0.40 s · the replay has nothing after',
      'Holds the first frame for 0.60 s · the card has nothing before',
    ]);
    expect(transitionTip({ ...joined, shortened: true })).toContain('shortened from 1.00 s');
  });
});
