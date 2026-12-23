// Starting and ending the video at a time (`startVideoAt`, `endVideoAt`): what each clip becomes,
// on a new project's time line and on small ones made for one rule, and when neither can be done.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { clipEnd, timelineEnd } from '../src/edit/clips.ts';
import type { VideoEnd } from '../src/edit/ops/video-ends.ts';
import { lockedPastEnd, videoEndsRefusal } from '../src/edit/ops/video-ends.ts';
import { cards } from './edit-card-fixtures.ts';
import {
  audioTrack,
  background,
  element,
  fail,
  gameplay,
  media,
  playAudio,
  scene,
  song,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';
import { clipOf, CTX, idsOf, ok, refused } from './edit-ops-fixtures.ts';

const end = (at: number) => ({ op: 'endVideoAt', at }) as const;
const start = (at: number) => ({ op: 'startVideoAt', at }) as const;
const why = (value: EditTimeline, at: number, which: VideoEnd) =>
  videoEndsRefusal(value, at, which, CTX.frameMs);
const span = (value: EditTimeline, id: string): [number, number] => {
  const clip = clipOf(value, id)!;
  const round = (ms: number) => Math.round(ms * 1000) / 1000;
  return [round(clip.start), round(clipEnd(clip, value.clockRate))];
};
const tracksOf = (value: EditTimeline) => [...value.video, ...value.audio];
/** Where each track ends, by its id. */
const trackEnds = (value: EditTimeline) =>
  Object.fromEntries(
    tracksOf(value).map((track) => [
      track.id,
      Math.max(0, ...track.clips.map((clip) => span(value, clip.id)[1])),
    ]),
  );

const LENGTH = 5000;
/**
 * The play from 3 s to 33 s after an opening card, and a results card of 5 s after it: a HUD
 * element, the background and the sound go with the play; the card has a song that goes on from it,
 * and a background of its own unless it has `behind`.
 */
function project(card: Partial<SceneClip> = {}, playedOn = 0): EditTimeline {
  const stop = 33_000 + playedOn;
  const own = card.behind === undefined ? [background('b2', 33_000, LENGTH)] : [];
  return timeline({
    video: [
      videoTrack('background', [
        background('b0', 0, 3000),
        background('b1', 3000, stop - 3000),
        ...own,
      ]),
      videoTrack('play', [gameplay('g', 3000, 1000, 31_000 + playedOn)]),
      videoTrack('hud', [element('pp', 'pp', 3000, stop - 3000, { replay: { inPoint: 1000 } })]),
      videoTrack(
        'cards',
        [
          scene('intro', 0, 3000, { scene: 'beatmapCard' }),
          scene('r', 33_000, LENGTH, { scene: 'results', ...card }),
        ],
        { transitions: [transition('dip', 'dipToBlack', 1000, { edge: 'end', clip: 'r' })] },
      ),
    ],
    audio: [
      audioTrack('game', [playAudio('ga', 3000, 1000, 31_000 + playedOn)]),
      audioTrack('music', [song('s0', 0, 0, 3000), song('s', 33_000, 31_000, LENGTH, 'play')]),
    ],
    links: [
      { id: 'l-g', clips: ['g', 'ga'], fadesLinked: true },
      { id: 'l-intro', clips: ['b0', 'intro', 's0'], fadesLinked: true },
      { id: 'l-r', clips: [...own.map(({ id }) => id), 'r', 's'], fadesLinked: true },
    ],
  });
}
const over = { behind: { dim: 0.7, blur: 28 } };

describe('ending the video with a card over the play', () => {
  it('starts the card there, whole, and ends every track with it', () => {
    const { timeline: made, label } = ok(project(over), end(20_000));
    expect(label).toBe('End video here');
    expect(span(made, 'r')).toEqual([20_000, 25_000]);
    expect(span(made, 'g')).toEqual([3000, 25_000]);
    expect(trackEnds(made)).toEqual({
      background: 25_000,
      play: 25_000,
      hud: 25_000,
      cards: 25_000,
      game: 25_000,
      music: 25_000,
    });
    expect(timelineEnd(made)).toBe(25_000);
    // What is before the end is as it was.
    expect(clipOf(made, 'intro')).toEqual(clipOf(project(over), 'intro'));
    expect(clipOf(made, 's0')).toEqual(clipOf(project(over), 's0'));
  });

  it('switches the song of the card off under the play’s sound, which fades as the card goes', () => {
    const { timeline: made } = ok(project(over), end(20_000));
    expect(clipOf(made, 's')).toMatchObject({ disabled: true, start: 20_000, duration: LENGTH });
    expect(clipOf(made, 'ga')!.fadeOutMs).toBe(1000);
  });

  it('gives every clip its length back when the end goes back to where it was', () => {
    const first = ok(project(over), end(25_000)).timeline;
    const earlier = ok(first, end(10_000)).timeline;
    expect(earlier).not.toEqual(first);
    expect(ok(earlier, end(25_000)).timeline).toEqual(first);
  });

  it('lets the song go on where the play’s sound stops, and takes no fade along', () => {
    const early = ok(project(over), end(20_000)).timeline;
    // The replay ends at 63 s: the end of the card is 2 s past it.
    const late = ok(early, end(60_000)).timeline;
    expect(span(late, 'g')).toEqual([3000, 65_000]);
    expect(span(late, 'ga')).toEqual([3000, 63_000]);
    expect(span(late, 's')).toEqual([63_000, 65_000]);
    expect(clipOf(late, 's')).toMatchObject({ disabled: false, inPoint: 61_000 });
    expect(clipOf(late, 'ga')!.fadeOutMs).toBe(0);
    const back = ok(late, end(20_000)).timeline;
    expect(back).toEqual(early);
  });

  it('cuts a track that has a background of the card where that starts', () => {
    const value = project(over);
    value.video[0]!.clips.push(background('b2', 33_000, LENGTH));
    value.links[2]!.clips = ['b2', 'r', 's'];
    const made = ok(value, end(20_000)).timeline;
    expect(span(made, 'b1')).toEqual([3000, 20_000]);
    expect(span(made, 'b2')).toEqual([20_000, 25_000]);
    expect(span(made, 'g')).toEqual([3000, 25_000]);
    expect(span(ok(made, end(33_000)).timeline, 'b1')).toEqual([3000, 33_000]);
  });
});

describe('ending the video with a card that covers it', () => {
  it('cuts the tracks where the card starts, and the song goes on from the play’s sound', () => {
    const made = ok(project(), end(20_000)).timeline;
    expect(span(made, 'r')).toEqual([20_000, 25_000]);
    expect(trackEnds(made)).toMatchObject({
      background: 25_000,
      play: 20_000,
      hud: 20_000,
      game: 20_000,
    });
    expect(span(made, 'b1')).toEqual([3000, 20_000]);
    expect(clipOf(made, 's')).toMatchObject({ start: 20_000, inPoint: 18_000, disabled: false });
    expect(clipOf(made, 'ga')!.fadeOutMs).toBe(0);
    expect(ok(made, end(33_000)).timeline).toEqual(project());
  });

  it('brings a new project back to what it was, its transitions and links with it', () => {
    const value = cards();
    const card = clipOf(value, 'results')!;
    const play = clipOf(value, 'playfield-1')!;
    const middle = Math.round((play.start + 20_000) / CTX.frameMs) * CTX.frameMs;
    const made = ok(value, end(middle)).timeline;
    expect(span(made, 'results')[0]).toBeCloseTo(middle, 2);
    expect(span(made, 'background-results')).toEqual(span(made, 'results'));
    expect(span(made, 'background-gameplay')[1]).toBeCloseTo(middle, 2);
    expect(timelineEnd(made)).toBeCloseTo(middle + clipEnd(card, value.clockRate) - card.start, 2);
    const back = ok(made, end(card.start)).timeline;
    expect(back.links).toEqual(value.links);
    for (const [index, track] of back.video.entries()) {
      expect(track.transitions, track.id).toEqual(value.video[index]!.transitions);
      for (const clip of track.clips) expect(span(back, clip.id)).toEqual(span(value, clip.id));
    }
    expect(back.video.map((t) => t.clips.length)).toEqual(value.video.map((t) => t.clips.length));
  });
});

describe('ending the video with a card that has nothing of its own under it', () => {
  const bare = () => {
    const value = project();
    value.video[0]!.clips.pop();
    value.links[2]!.clips = ['r', 's'];
    return value;
  };

  it('goes on with the play under it, whether that is darkened or not', () => {
    const { behind: _, ...plain } = clipOf(
      ok(project(over), end(20_000)).timeline,
      'r',
    ) as SceneClip;
    const made = ok(bare(), end(20_000)).timeline;
    expect(clipOf(made, 'r')).toEqual(plain);
    expect(span(made, 'g')).toEqual([3000, 25_000]);
    expect(span(made, 'b1')).toEqual([3000, 25_000]);
    expect(why(made, 20_000, 'end')).toBe('The video already ends here');
  });

  it('goes on with the play when the background does not come along', () => {
    const [free, held] = [project(), project()];
    free.links[2]!.clips = ['r', 's'];
    held.video[0]!.locked = true;
    expect(why(held, 33_000, 'end')).toBe('The video already ends here');
    expect(span(ok(free, end(33_000)).timeline, 'b2')).toEqual([33_000, 38_000]);
    for (const value of [free, held]) {
      const made = ok(value, end(20_000)).timeline;
      expect(span(made, 'g')).toEqual([3000, 25_000]);
      expect(why(made, 20_000, 'end')).toBe('The video already ends here');
    }
  });

  it('goes on with the play when the background is switched off', () => {
    const [clip, track] = [project(), project()];
    clipOf(clip, 'b2')!.disabled = true;
    track.video[0]!.disabled = true;
    for (const value of [clip, track]) {
      const made = ok(value, end(20_000)).timeline;
      expect(span(made, 'g')).toEqual([3000, 25_000]);
      expect(why(made, 20_000, 'end')).toBe('The video already ends here');
    }
  });

  it('is the same the second time when the background is of another start', () => {
    const value = project();
    Object.assign(clipOf(value, 'b2')!, { start: 34_000, duration: LENGTH - 1000 });
    const made = ok(value, end(20_000)).timeline;
    expect(span(made, 'g')).toEqual([3000, 25_000]);
    expect(why(made, 20_000, 'end')).toBe('The video already ends here');
  });

  it('leaves the linked clips it comes to lie over a link of their own, and those on a locked track', () => {
    const value = (locked: boolean) => {
      const made = project(over);
      made.audio.push(audioTrack('voice', [media('m', 22_000, 2000)]));
      made.video.push(videoTrack('texts', [element('t', 'text', 21_000, 2000, { replay: null })]));
      made.links[2]!.clips = ['m', 'r', 's', 't'];
      made.video.at(-1)!.locked = locked;
      return made;
    };
    const linksOf = (made: EditTimeline) => made.links.map(({ clips }) => clips);
    const free = ok(value(false), end(20_000)).timeline;
    expect(linksOf(free)).toContainEqual(['m', 't']);
    expect(linksOf(free)).toContainEqual(['r', 's']);
    const held = ok(value(true), end(20_000)).timeline;
    expect(linksOf(held)).toContainEqual(['r', 's', 't']);
    expect(linksOf(held).flat()).not.toContain('m');
    for (const made of [free, held]) {
      expect(why(made, 20_000, 'end')).toBe('The video already ends here');
    }
  });

  it('gives a play that was cut where the card starts its length back', () => {
    const cut = ok(project(), end(20_000)).timeline;
    cut.video[0]!.clips.pop();
    cut.links[2]!.clips = ['r', 's'];
    const made = ok(cut, end(20_000)).timeline;
    expect(span(made, 'g')).toEqual([3000, 25_000]);
    expect(timelineEnd(made)).toBe(25_000);
  });
});

describe('what ending the video does to the other clips', () => {
  it('ends at the time itself without a results card, and grows back what stopped there', () => {
    const value = project();
    value.video[0]!.clips.pop();
    value.video[3]!.clips.pop();
    value.video[3]!.transitions = [];
    value.audio[1]!.clips.pop();
    value.links.pop();
    const made = ok(value, end(20_000)).timeline;
    expect(timelineEnd(made)).toBe(20_000);
    expect(clipOf(made, 'ga')!.fadeOutMs).toBe(0);
    expect(ok(made, end(33_000)).timeline).toEqual(value);
  });

  it('removes a clip that starts after the cut, and does not bring it back', () => {
    const value = project();
    value.video[2]!.clips = [
      element('a', 'pp', 3000, 10_000, { replay: { inPoint: 1000 } }),
      element('b', 'pp', 15_000, 18_000, { replay: { inPoint: 13_000 } }),
    ];
    const made = ok(value, end(14_000)).timeline;
    expect(idsOf(made, 'hud')).toEqual(['a']);
    // A clip that ended before the cut keeps its end, then and later.
    expect(span(made, 'a')).toEqual([3000, 13_000]);
    expect(idsOf(ok(made, end(33_000)).timeline, 'hud')).toEqual(['a']);
    expect(span(ok(made, end(33_000)).timeline, 'a')).toEqual([3000, 13_000]);
  });

  it('keeps the keyframes of a clip it cuts, so that they are there when it grows back', () => {
    const value = project();
    const hud = clipOf(value, 'pp') as Extract<VideoClip, { kind: 'element' }>;
    hud.transform.opacity.keys = [
      { id: 'k1', at: 1000, value: 0, curve: [0, 0, 1, 1] },
      { id: 'k2', at: 25_000, value: 1, curve: [0, 0, 1, 1] },
    ];
    const made = ok(value, end(20_000)).timeline;
    expect((clipOf(made, 'pp') as typeof hud).transform).toEqual(hud.transform);
  });

  it('grows a clip no further than the next one on its track', () => {
    const value = project();
    value.video[2]!.clips = [
      element('a', 'pp', 3000, 30_000, { replay: { inPoint: 1000 } }),
      element('b', 'text', 40_000, 1000, { replay: null }),
    ];
    const made = ok(value, end(50_000)).timeline;
    expect(span(made, 'a')).toEqual([3000, 40_000]);
    expect(span(made, 'b')).toEqual([40_000, 41_000]);
  });

  it('drops the failure effect after the cut, and never grows one past its longest', () => {
    const value = project({ start: 34_500 });
    value.video[1]!.clips.push(fail('f', 33_000, 1500));
    value.audio[1]!.clips[1]!.start = 34_500;
    expect(idsOf(ok(value, end(20_000)).timeline, 'play')).toEqual(['g']);
    expect(span(ok(value, end(40_000)).timeline, 'f')).toEqual([33_000, 36_000]);
  });

  it('refuses a cut that leaves a clip shorter than it may be, naming it', () => {
    expect(refused(project(), end(3200))).toMatch(/Playfield.*shorter than/);
  });

  it('leaves the clips of locked tracks, linked or not, and says which run on', () => {
    const value = project(over);
    value.audio[1]!.locked = true;
    value.video[2]!.locked = true;
    const made = ok(value, end(20_000)).timeline;
    expect(made.audio[1]).toEqual(value.audio[1]);
    expect(made.video[2]).toEqual(value.video[2]);
    expect(span(made, 'r')).toEqual([20_000, 25_000]);
    expect(lockedPastEnd(made)).toEqual(['V3', 'A2']);
    expect(lockedPastEnd(value)).toEqual([]);
    value.video[2]!.disabled = true;
    expect(lockedPastEnd(ok(value, end(20_000)).timeline)).toEqual(['A2']);
  });

  it('takes the last of two results cards, and leaves a play linked to the card where it is', () => {
    const value = project();
    value.video[3]!.clips.splice(1, 0, scene('r0', 10_000, 2000, { scene: 'results' }));
    value.links = [{ id: 'l-r', clips: ['b2', 'g', 'r', 's'], fadesLinked: true }];
    const made = ok(value, end(20_000)).timeline;
    expect(span(made, 'r0')).toEqual([10_000, 12_000]);
    expect(span(made, 'r')).toEqual([20_000, 25_000]);
    expect(span(made, 'g')).toEqual([3000, 20_000]);
  });

  it('takes a results card that is switched off along, and ends the video where it starts', () => {
    const value = project({ ...over, disabled: true });
    clipOf(value, 's')!.disabled = true;
    const made = ok(value, end(20_000)).timeline;
    expect(span(made, 'r')).toEqual([20_000, 25_000]);
    expect(timelineEnd(made)).toBe(20_000);
  });

  it('keeps folders of tracks', () => {
    const value = project();
    value.groups = [{ id: 'folder', kind: 'video', name: 'HUD', collapsed: true }];
    value.video[2]!.group = 'folder';
    const made = ok(value, end(20_000)).timeline;
    expect(made.groups).toEqual(value.groups);
    expect(made.video[2]!.group).toBe('folder');
  });
});

describe('what comes back when the end is put later again', () => {
  const twice = (value: EditTimeline, first: number, second: number) =>
    ok(ok(value, end(first)).timeline, end(second)).timeline;
  /** `project(over)` with `clips` on a track of their own above the play. */
  const withClips = (...clips: VideoClip[]) => {
    const value = project(over);
    value.video.push(videoTrack('extra', clips));
    return value;
  };

  it('leaves a text and a picture that were cut at the length they were cut to', () => {
    const value = withClips(
      element('title', 'text', 16_000, 3000, { replay: { inPoint: 14_000 } }),
      element('late', 'image', 21_000, 3000, { replay: null }),
    );
    const cut = ok(value, end(12_000)).timeline;
    expect(span(cut, 'title')).toEqual([16_000, 17_000]);
    expect(idsOf(cut, 'extra')).toEqual(['title']);
    const later = ok(cut, end(33_000)).timeline;
    expect(span(later, 'title')).toEqual([16_000, 17_000]);
    expect(idsOf(later, 'extra')).toEqual(['title']);
    expect(span(later, 'g')).toEqual([3000, 38_000]);
  });

  it('leaves a sound of the library at the length it was cut to, with its way out', () => {
    const value = project(over);
    value.audio.push(audioTrack('voice', [media('m', 15_000, 4000)]));
    const cut = ok(value, end(12_000)).timeline;
    const later = ok(cut, end(33_000)).timeline;
    expect(span(later, 'm')).toEqual([15_000, 17_000]);
    expect(clipOf(later, 'm')).toEqual(clipOf(cut, 'm'));
  });

  it('gives back a text and a sound that start with the play', () => {
    const value = withClips(element('name', 'text', 3000, 35_000, { replay: null }));
    value.audio.push(audioTrack('voice', [media('m', 3000, 35_000)]));
    const later = twice(value, 12_000, 33_000);
    expect(span(later, 'name')).toEqual([3000, 38_000]);
    expect(span(later, 'm')).toEqual([3000, 38_000]);
  });

  it('gives back both what a split of the play left and the text that starts with it', () => {
    const value = withClips(
      element('early', 'text', 3000, 7000, { replay: null }),
      element('name', 'text', 10_000, 28_000, { replay: null }),
    );
    value.video[1]!.clips = [gameplay('g', 3000, 1000, 8000), gameplay('g2', 10_000, 8000, 31_000)];
    const later = twice(value, 12_000, 33_000);
    expect(span(later, 'g')).toEqual([3000, 10_000]);
    expect(span(later, 'g2')).toEqual([10_000, 38_000]);
    expect(span(later, 'early')).toEqual([3000, 10_000]);
    expect(span(later, 'name')).toEqual([10_000, 38_000]);
  });

  it('gives back the later part of a HUD element and of the background under the play', () => {
    const value = project(over);
    value.video[0]!.clips = [background('b1', 3000, 9000), background('b2', 12_000, 26_000)];
    value.video[2]!.clips = [
      element('pp', 'pp', 3000, 9000, { replay: { inPoint: 1000 } }),
      element('pp2', 'pp', 12_000, 26_000, { replay: { inPoint: 10_000 } }),
    ];
    value.links = [];
    const later = twice(value, 14_000, 33_000);
    expect(span(later, 'pp')).toEqual([3000, 12_000]);
    expect(span(later, 'pp2')).toEqual([12_000, 38_000]);
    expect(span(later, 'b2')).toEqual([12_000, 38_000]);
  });

  it('gives back a HUD element that shows the result', () => {
    const value = project(over);
    value.video[2]!.clips = [element('board', 'leaderboard', 8000, 30_000, { replay: null })];
    expect(span(twice(value, 12_000, 33_000), 'board')).toEqual([8000, 38_000]);
  });

  it('lets the play run on under a card that lies over it from now on, where the video ends', () => {
    const value = withClips(
      element('title', 'text', 16_000, 4000, { replay: null }),
      element('name', 'image', 20_000, 3000, { replay: null }),
    );
    value.video.push(videoTrack('credits', [element('credit', 'text', 3000, 17_000)]));
    value.audio.push(audioTrack('voice', [media('m', 15_000, 5000)]));
    delete (clipOf(value, 'r') as SceneClip).behind;
    value.video[0]!.clips.push(background('b2', 33_000, LENGTH));
    value.links[2]!.clips = ['b2', 'r', 's'];
    const covered = ok(value, end(20_000)).timeline;
    expect(span(covered, 'g')).toEqual([3000, 20_000]);
    expect(why(covered, 20_000, 'end')).toBe('The video already ends here');

    const lying = ok(covered, { op: 'setBehind', clips: ['r'], patch: over.behind }).timeline;
    expect(why(lying, 20_000, 'end')).toBeNull();
    const made = ok(lying, end(20_000)).timeline;
    expect(span(made, 'r')).toEqual([20_000, 25_000]);
    for (const id of ['g', 'pp', 'ga', 'credit']) {
      expect(span(made, id), id).toEqual([3000, 25_000]);
    }
    expect(span(made, 'b1')).toEqual([3000, 20_000]);
    expect(span(made, 'title')).toEqual([16_000, 20_000]);
    expect(span(made, 'm')).toEqual([15_000, 20_000]);
    expect(refused(made, end(20_000))).toBe('The video already ends here');
  });

  it('does nothing the second time, also to a clip that ended by itself at the time', () => {
    const value = project(over);
    value.video[2]!.clips = [element('pp', 'pp', 3000, 17_000, { replay: { inPoint: 1000 } })];
    const made = ok(value, end(20_000)).timeline;
    expect(span(made, 'pp')).toEqual([3000, 25_000]);
    expect(refused(made, end(20_000))).toBe('The video already ends here');
  });

  it('does nothing the second time with another results card in what is left', () => {
    const value = withClips(scene('r0', 22_000, 2000, { scene: 'results' }));
    const made = ok(value, end(20_000)).timeline;
    expect([span(made, 'r'), span(made, 'r0')]).toEqual([
      [20_000, 25_000],
      [22_000, 24_000],
    ]);
    expect(refused(made, end(20_000))).toBe('The video already ends here');
  });

  it('does all of it the first time without a results card, when what ended last goes', () => {
    const value = project();
    value.video[0]!.clips.pop();
    value.video[3]!.clips = [element('credits', 'text', 40_000, 2000, { replay: null })];
    value.video[3]!.transitions = [];
    value.audio[1]!.clips = [];
    value.links = [];
    const made = ok(value, end(36_000)).timeline;
    expect(span(made, 'g')).toEqual([3000, 36_000]);
    expect(refused(made, end(36_000))).toBe('The video already ends here');
  });
});

describe('starting the video', () => {
  it('starts the play at the moment of the time, after the opening card as it was', () => {
    const value = project();
    const { timeline: made, label } = ok(value, start(13_000));
    expect(label).toBe('Start video here');
    expect(clipOf(made, 'g')).toMatchObject({ start: 3000, inPoint: 11_000, outPoint: 31_000 });
    expect(clipOf(made, 'pp')).toMatchObject({ start: 3000, replay: { inPoint: 11_000 } });
    expect(clipOf(made, 'ga')).toMatchObject({ start: 3000, inPoint: 11_000 });
    for (const id of ['intro', 's0', 'b0']) expect(clipOf(made, id)).toEqual(clipOf(value, id));
    expect(span(made, 'r')).toEqual([23_000, 28_000]);
    expect(span(made, 's')).toEqual([23_000, 28_000]);
    expect(made.links).toEqual(value.links);
  });

  it('keeps an opening card that lies over the play, and what goes with it', () => {
    const value = project();
    value.video[3]!.clips = [scene('intro', 3000, 3000, { scene: 'playerCard', ...over })];
    value.video[3]!.transitions = [];
    value.audio[1]!.clips = [song('s0', 3000, 0, 3000)];
    value.links = [{ id: 'l', clips: ['g', 'intro', 's0'], fadesLinked: true }];
    const made = ok(value, start(13_000)).timeline;
    expect(span(made, 'intro')).toEqual([3000, 6000]);
    expect(span(made, 's0')).toEqual([3000, 6000]);
    expect(clipOf(made, 'g')).toMatchObject({ start: 3000, inPoint: 11_000 });
  });

  it('treats a card in the middle of the play as any other clip', () => {
    const value = project();
    value.video.push(
      videoTrack('middle', [
        scene('before', 6000, 3000, { scene: 'playerCard' }),
        scene('across', 11_000, 4000, { scene: 'beatmapCard' }),
        scene('after', 20_000, 3000, { scene: 'playerCard' }),
      ]),
    );
    const made = ok(value, start(13_000)).timeline;
    expect(idsOf(made, 'middle')).toEqual(['across', 'after']);
    expect(span(made, 'across')).toEqual([3000, 5000]);
    expect(span(made, 'after')).toEqual([10_000, 13_000]);
    expect(span(made, 'intro')).toEqual([0, 3000]);
  });

  it('keeps the way into the play: its dissolve out of the card', () => {
    const value = cards();
    const play = clipOf(value, 'playfield-1')!;
    const at = Math.round((play.start + 10_000) / CTX.frameMs) * CTX.frameMs;
    const made = ok(value, start(at)).timeline;
    for (const [index, track] of made.video.entries()) {
      expect(track.transitions, track.id).toEqual(value.video[index]!.transitions);
    }
    expect(span(made, 'playfield-1')[0]).toBe(span(value, 'playfield-1')[0]);
  });

  it('cuts the time out of a clip that began before the play, as Ripple delete does', () => {
    const value = project();
    value.audio.push(audioTrack('voice', [media('m', 0, 33_000)]));
    const made = ok(value, start(13_000)).timeline;
    const clips = made.audio[2]!.clips.map((clip) => span(made, clip.id));
    expect(clips).toEqual([
      [0, 3000],
      [3000, 23_000],
    ]);
    expect(made.audio[2]!.clips[1]).toMatchObject({ inPoint: 13_000 });
  });

  it('leaves locked tracks, and takes away what lies in the time taken', () => {
    const value = project();
    value.video[2]!.clips = [element('early', 'text', 4000, 2000, { replay: null })];
    value.audio[0]!.locked = true;
    const made = ok(value, start(13_000)).timeline;
    expect(idsOf(made, 'hud')).toEqual([]);
    expect(made.audio[0]).toEqual(value.audio[0]);
  });

  it('goes with the end: both ways round give the same video', () => {
    const value = project(over);
    const one = ok(ok(value, start(13_000)).timeline, end(15_000)).timeline;
    const other = ok(ok(value, end(25_000)).timeline, start(13_000)).timeline;
    expect(one).toEqual(other);
  });
});

describe('when it cannot be done', () => {
  const both = (value: EditTimeline, at: number) => [
    why(value, at, 'start'),
    why(value, at, 'end'),
  ];
  const INTO = 'Move the playhead into the play';

  it('says so without gameplay on the time line', () => {
    const value = project();
    value.video[1]!.clips = [];
    expect(both(value, 20_000)).toEqual(Array(2).fill('No gameplay on the timeline'));
  });

  it('says so before the play and at its first frame', () => {
    expect(both(project(), 1000)).toEqual([INTO, INTO]);
    expect(both(project(), 3000)).toEqual([INTO, INTO]);
    expect(both(project(), 3000 + CTX.frameMs)).toEqual([null, null]);
  });

  it('says so of the start past the play, or once the results card has started', () => {
    const bare = project();
    bare.video[3]!.clips.pop();
    bare.video[3]!.transitions = [];
    expect(both(bare, 34_000)).toEqual([INTO, null]);
    const card = 'The Results card has already started here';
    expect(both(project(over, 10_000), 34_000)).toEqual([card, null]);
    expect(why(project(over, 10_000), 33_000 - CTX.frameMs, 'start')).toBeNull();
  });

  it('says so of the end with the results card on a locked track', () => {
    const value = project();
    value.video[3]!.locked = true;
    expect(both(value, 20_000)).toEqual([null, 'The Results track is locked']);
  });

  it('says so of the end where the video ends already, and only there', () => {
    const already = 'The video already ends here';
    expect(why(project(), 33_000, 'end')).toBe(already);
    const made = ok(project(over), end(20_000)).timeline;
    expect(why(made, 20_000, 'end')).toBe(already);
    expect(why(made, 20_000 + CTX.frameMs, 'end')).toBeNull();
    // A track that runs on past the card is something to cut.
    const longer = project();
    longer.audio.push(audioTrack('voice', [media('m', 0, 40_000)]));
    expect(why(longer, 33_000, 'end')).toBeNull();
  });

  it('refuses the edit with the same words, changing nothing', () => {
    expect(refused(project(), start(1000))).toBe(INTO);
    expect(refused(project(), end(33_000))).toBe('The video already ends here');
  });
});
