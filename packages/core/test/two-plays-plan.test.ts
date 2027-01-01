import { describe, expect, it } from 'vitest';
import { lookKey } from '../src/edit/clip-look.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import type {
  EditTimeline,
  ElementClip,
  FailClip,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import type { Layer } from '../src/edit/frame-plan.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import { playOf } from '../src/edit/plays.ts';
import type { PlayNumber, PlaysFacts } from '../src/edit/plays.ts';
import { finalFromOf, playfieldTimeAt, playMomentAt } from '../src/edit/replay.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
import {
  element,
  facts,
  gameplay,
  scene,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';
import { CTX, ok, refused } from './edit-ops-fixtures.ts';
import { FRAME, input, layersAt, ofKind, planAt } from './edit-plan-fixtures.ts';
import {
  alone,
  BOTH,
  factsAlone,
  newVideo,
  ofSecond,
  second,
  sideBySide,
  twoPlays,
  unnamed,
} from './two-plays-fixtures.ts';

/** Frames spread over the video, and those around every edge and the transition's ends. */
const MOMENTS = [
  ...Array.from({ length: 700 }, (_, index) => index * 97),
  ...[3000, 32_800, 33_000, 33_200, 42_000, 43_500, 63_000].flatMap((edge) => [
    edge - FRAME,
    edge - 1e-3,
    edge,
    edge + FRAME,
  ]),
];

function playOfLayer(layer: Layer): PlayNumber | null {
  if (layer.kind === 'dissolve') return playOfLayer(layer.from);
  if (layer.kind !== 'play' && layer.kind !== 'fail' && layer.kind !== 'element') return null;
  return playOf(layer);
}

const planned = (value: EditTimeline, played: PlaysFacts, t: number) =>
  layersAt(input(value, { facts: played }), t);

function advanceOf(value: EditTimeline, played: PlaysFacts, t: number) {
  const planner = new FramePlanner(input(value, { facts: played }));
  return planner.advance(planner.select(t), t);
}

describe('the frame plan of two plays', () => {
  it.each([1, 2] as const)('draws play %i as the time line of that play alone does', (play) => {
    const value = sideBySide();
    const own = alone(value, play);
    let drawn = 0;
    for (const t of MOMENTS) {
      // The failure of the second play stays on past its clip, which ends at 43.5 s.
      const layers = planned(value, BOTH, t).filter(
        (layer) => playOfLayer(layer) === play && (layer.kind !== 'fail' || t < 43_500),
      );
      expect(unnamed(layers), `at ${t}`).toEqual(planned(own, factsAlone(BOTH, play), t));
      drawn += layers.length;
    }
    expect(drawn).toBeGreaterThan(500);
  });

  it('holds what a failed play shows at its end while the other one goes on', () => {
    const played = twoPlays(facts({ end: 40_000, failTime: 40_000 }), facts({}));
    const value = newVideo(played.first, played.others[0]!.facts);
    const readAt = (t: number) =>
      new Map(
        ofKind(planned(value, played, t), 'element').map((layer) => [layer.clipId, layer.data]),
      );
    // The video starts at 1 s of the beatmap: 45 s into it, the failed play is 6 s past its end.
    const read = readAt(45_000);
    for (const id of ['accuracy-1-clip', 'player-info-1-clip']) {
      expect(read.get(id), id).toMatchObject({ time: 40_000, glideTime: 46_000 });
    }
    for (const id of ['accuracy-2-clip', 'player-info-2-clip']) {
      expect(read.get(id), id).toMatchObject({ time: 46_000 });
      expect(read.get(id), id).not.toHaveProperty('glideTime');
    }
  });

  describe('the half of a failed play once its effect is over', () => {
    // Play 1 stops at 39 s of the video and its effect lasts 1.5 s; play 2 goes on to 60 s.
    const played = twoPlays(facts({ end: 40_000, failTime: 40_000 }), facts({}));
    const video = () => newVideo(played.first, played.others[0]!.facts);
    const failsAt = (value: EditTimeline, t: number, by: PlaysFacts = played) =>
      ofKind(planned(value, by, t), 'fail').map((layer) => ({
        play: playOf(layer),
        progress: layer.progress,
        opacity: layer.placement.opacity,
      }));
    const held = { play: 1, progress: 1, opacity: 1 };

    it('keeps the last picture of the effect to where the pictures end, and fades there', () => {
      const value = video();
      expect(failsAt(value, 39_750)).toEqual([{ play: 1, progress: 0.5, opacity: 1 }]);
      for (const t of [40_500, 40_501, 45_000, 59_000]) {
        expect(failsAt(value, t), `at ${t}`).toEqual([held]);
      }
      const [fading] = failsAt(value, 59_750);
      expect(fading!.progress).toBe(1);
      expect(fading!.opacity).toBeGreaterThan(0);
      expect(fading!.opacity).toBeLessThan(1);
      expect(failsAt(value, 60_000)).toEqual([]);
    });

    it('goes through the failed play to the end of its effect, held there', () => {
      const value = video();
      for (const t of [39_750, 45_000]) {
        const stage = advanceOf(value, played, t).stages.find((one) => one.kind === 'fail');
        expect(stage).toMatchObject({ progress: t === 39_750 ? 0.5 : 1 });
      }
    });

    it('lasts through the effect of a play that fails later, and goes with it', () => {
      const both = twoPlays(
        facts({ end: 40_000, failTime: 40_000 }),
        facts({ end: 50_000, failTime: 50_000 }),
      );
      const value = newVideo(both.first, both.others[0]!.facts);
      expect(failsAt(value, 49_750, both)).toEqual([held, { play: 2, progress: 0.5, opacity: 1 }]);
      expect(failsAt(value, 50_500, both)).toEqual([]);
    });

    it('ends with its own clip where the play that goes on ends first', () => {
      const late = twoPlays(facts({}), facts({ end: 40_000, failTime: 40_000 }));
      const value = newVideo(late.first, late.others[0]!.facts);
      for (const track of value.video) {
        for (const clip of track.clips) {
          if (clip.kind === 'playfield' && playOf(clip) === 1) clip.outPoint = 30_000;
        }
      }
      expect(failsAt(value, 40_000, late)).toEqual([{ play: 2, progress: 2 / 3, opacity: 1 }]);
      expect(failsAt(value, 40_600, late)).toEqual([]);
    });

    it('is not kept where its clip is switched off, and stops at the next clip of its track', () => {
      const value = video();
      const track = value.video.find((one) => one.clips.some((clip) => clip.kind === 'fail'))!;
      const fail = track.clips.find((clip) => clip.kind === 'fail')!;
      fail.disabled = true;
      expect(failsAt(value, 45_000)).toEqual([]);
      fail.disabled = false;
      const [field] = track.clips;
      const short = {
        id: 'again',
        start: 44_000,
        outPoint: (field as PlayfieldClip).inPoint + 500,
      };
      (track.clips as unknown[]).push({ ...field!, ...short });
      track.transitions = [];
      expect(failsAt(value, 43_999)).toEqual([held]);
      expect(failsAt(value, 45_000)).toEqual([]);
    });

    it.each([
      ['both at one moment', 40_000, 40_000],
      ['one as it starts', 1500, 40_000],
      ['one at the last object', 60_999, 40_000],
    ])('rests both halves to one end: %s', (_name, first, other) => {
      const both = twoPlays(
        facts({ end: first, failTime: first }),
        facts({ end: other, failTime: other }),
      );
      const value = newVideo(both.first, both.others[0]!.facts);
      // The video starts at 1 s of the beatmap; each effect lasts 1.5 s.
      const end = Math.max(first, other) - 1000 + 1500;
      const progressAt = (failTime: number) => Math.min(1, (end - 501 - failTime + 1000) / 1500);
      expect(failsAt(value, end - 501, both)).toEqual([
        { play: 1, progress: progressAt(first), opacity: 1 },
        { play: 2, progress: progressAt(other), opacity: 1 },
      ]);
      for (const { opacity } of failsAt(value, end - 250, both)) expect(opacity).toBeLessThan(1);
      expect(failsAt(value, end, both)).toEqual([]);
    });

    it('fades where the pictures end after a frame before it was asked for', () => {
      const planner = new FramePlanner(input(video(), { facts: played }));
      const opacityAt = (t: number) =>
        ofKind(planner.plan(planner.select(t), t).layers, 'fail')[0]!.placement.opacity;
      expect(opacityAt(45_000)).toBe(1);
      expect(opacityAt(59_750)).toBeLessThan(1);
    });

    it('holds nothing in a video of one play', () => {
      const value = alone(video(), 1);
      const own = factsAlone(played, 1);
      // The elements of the two plays go with the second one.
      value.video = value.video.filter((one) =>
        one.clips.some((clip) => clip.kind === 'playfield' || clip.kind === 'fail'),
      );
      const track = value.video.find((one) => one.clips.some((clip) => clip.kind === 'fail'))!;
      const [field] = track.clips;
      value.video.push(
        videoTrack('later', [{ ...(field as PlayfieldClip), id: 'again', start: 50_000 }]),
      );
      expect(failsAt(value, 40_499, own)).toHaveLength(1);
      expect(failsAt(value, 45_000, own)).toEqual([]);
    });

    /** A playfield over the whole video and long past it, as a clip to be switched off. */
    const long = (value: EditTimeline): PlayfieldClip => {
      const field = value.video
        .flatMap((track): VideoClip[] => track.clips)
        .find((clip): clip is PlayfieldClip => clip.kind === 'playfield')!;
      return { ...structuredClone(field), id: 'long', start: 0, outPoint: field.inPoint + 100_000 };
    };
    const trackOfClip = (value: EditTimeline, id: string) =>
      value.video.find((track) => track.clips.some((clip) => clip.id === id))!;

    it('ends at a card after a cut, with its fade there', () => {
      const late = twoPlays(facts({}), facts({ end: 30_000, failTime: 30_000 }));
      const value = newVideo(late.first, late.others[0]!.facts);
      const track = trackOfClip(value, 'playfield-1');
      const [field] = track.clips as PlayfieldClip[];
      const rest = { ...structuredClone(field!), id: 'rest', start: 45_000, inPoint: 41_000 };
      field!.outPoint = 41_000;
      (track.clips as VideoClip[]).push(rest);
      track.transitions = [];
      value.video.push(videoTrack('between', [scene('card', 40_000, 5000)]));
      expect(failsAt(value, 39_000, late)).toEqual([{ play: 2, progress: 1, opacity: 1 }]);
      expect(failsAt(value, 39_750, late)[0]!.opacity).toBeLessThan(1);
      for (const t of [40_000, 42_000, 50_000]) expect(failsAt(value, t, late)).toEqual([]);
    });

    it('takes no switched-off clip or track for a picture', () => {
      const late = twoPlays(facts({}), facts({ end: 30_000, failTime: 30_000 }));
      for (const off of ['clip', 'track'] as const) {
        const value = newVideo(late.first, late.others[0]!.facts);
        const clip = long(value);
        const track = videoTrack('off', [clip]);
        if (off === 'clip') clip.disabled = true;
        else track.disabled = true;
        value.video.unshift(track);
        expect(failsAt(value, 60_000, late), off).toEqual([]);
      }
    });

    it('goes on over a switched-off clip of its track', () => {
      const late = twoPlays(facts({}), facts({ end: 30_000, failTime: 30_000 }));
      const value = newVideo(late.first, late.others[0]!.facts);
      const track = trackOfClip(value, 'fail-2');
      (track.clips as VideoClip[]).push({ ...long(value), start: 35_000, disabled: true });
      for (const t of [34_900, 35_500, 59_000]) {
        expect(failsAt(value, t, late), `at ${t}`).toEqual([{ play: 2, progress: 1, opacity: 1 }]);
      }
    });

    it('reads the pictures of plays and failures that lie apart in the order of time', () => {
      // Between two parts of play 1, at 40 s and 40.8 s, only the effect of play 2 is on.
      const late = twoPlays(facts({}), facts({ end: 40_500, failTime: 40_500 }));
      const value = newVideo(late.first, late.others[0]!.facts);
      const track = trackOfClip(value, 'playfield-1');
      const [field] = track.clips as PlayfieldClip[];
      const rest = { ...structuredClone(field!), id: 'rest', start: 40_800, inPoint: 41_800 };
      field!.outPoint = 41_000;
      (track.clips as VideoClip[]).push(rest);
      track.transitions = [];
      const clip = value.video
        .flatMap((one): VideoClip[] => one.clips)
        .find((one): one is ElementClip => one.id === 'accuracy-1-clip')!;
      clip.duration = 40_000;
      const shown = ofKind(planned(value, late, 45_000), 'element').map((layer) => layer.clipId);
      expect(shown).toContain(clip.id);
    });

    it('changes nothing of the stored time line', () => {
      const value = video();
      const before = structuredClone(value);
      planned(value, played, 45_000);
      expect(value).toEqual(before);
    });
  });

  describe('what is written of the plays while only failure effects go on', () => {
    const OF_PLAYS = [
      'accuracy-1-clip',
      'accuracy-2-clip',
      'comparison-clip',
      'map-info-clip',
      'player-info-1-clip',
      'player-info-2-clip',
    ];
    const failing = (first: number, other: number) => {
      const played = twoPlays(
        facts({ end: first, failTime: first }),
        facts({ end: other, failTime: other }),
      );
      return { played, value: newVideo(played.first, played.others[0]!.facts) };
    };
    const shown = (value: EditTimeline, played: PlaysFacts, t: number) =>
      ofKind(planned(value, played, t), 'element')
        .map((layer) => layer.clipId)
        .toSorted();
    const clipOf = (value: EditTimeline, id: string) =>
      value.video
        .flatMap((track): VideoClip[] => track.clips)
        .find((clip): clip is ElementClip | FailClip => clip.id === id)!;

    it.each([
      ['one after the other', 40_000, 50_000],
      ['the second one first', 50_000, 40_000],
      ['both at one moment', 50_000, 50_000],
    ])('stays to the end of the last effect: %s', (_name, first, other) => {
      const { played, value } = failing(first, other);
      // The video starts at 1 s of the beatmap: the last effect runs from 49 s to 50.5 s.
      for (const t of [48_999, 49_000, 50_499]) {
        expect(shown(value, played, t), `at ${t}`).toEqual(OF_PLAYS);
      }
      expect(shown(value, played, 50_500)).toEqual([]);
      // Each reads past the moment its play stopped, so each line is written.
      const data = new Map(
        ofKind(planned(value, played, 49_500), 'element').map((layer) => [
          layer.clipId,
          layer.data,
        ]),
      );
      expect(data.get('accuracy-1-clip')).toMatchObject({ time: first, glideTime: 50_500 });
      expect(data.get('accuracy-2-clip')).toMatchObject({ time: other, glideTime: 50_500 });
    });

    it('stays with an effect that outlasts the play that goes on', () => {
      const played = twoPlays(facts({ end: 60_500, failTime: 60_500 }), facts({}));
      const value = newVideo(played.first, played.others[0]!.facts);
      expect(shown(value, played, 60_999)).toEqual(OF_PLAYS);
      expect(shown(value, played, 61_000)).toEqual([]);
    });

    it('ends where it did when the last play passes', () => {
      const played = twoPlays(facts({ end: 40_000, failTime: 40_000 }), facts({}));
      const value = newVideo(played.first, played.others[0]!.facts);
      expect(shown(value, played, 59_999)).toEqual(OF_PLAYS);
      expect(shown(value, played, 60_000)).toEqual([]);
    });

    it('goes with an effect that was cut short', () => {
      const { played, value } = failing(40_000, 50_000);
      clipOf(value, 'fail-2').duration = 500;
      expect(shown(value, played, 49_499)).toEqual(OF_PLAYS);
      expect(shown(value, played, 49_500)).toEqual([]);
    });

    it('leaves what ends before the plays, or reads none, where it ends', () => {
      const { played, value } = failing(40_000, 50_000);
      // Ends with the first play, while the second one is still played.
      clipOf(value, 'accuracy-1-clip').duration = 39_000;
      value.video.push(videoTrack('caption', [element('words', 'text', 0, 49_000)]));
      expect(shown(value, played, 39_500)).not.toContain('accuracy-1-clip');
      expect(shown(value, played, 48_999)).toContain('words');
      expect(shown(value, played, 49_500)).not.toContain('words');
    });

    it('keeps to where a person ended an element, which is no end of a play', () => {
      const { played, value } = failing(40_000, 50_000);
      // Half a second into the last effect, which starts at 49 s.
      clipOf(value, 'accuracy-1-clip').duration = 49_500;
      expect(shown(value, played, 49_499)).toContain('accuracy-1-clip');
      expect(shown(value, played, 49_500)).not.toContain('accuracy-1-clip');
    });

    it('stops at the next clip of its track that is on', () => {
      const { played, value } = failing(40_000, 50_000);
      const track = value.video.find((one) => one.clips.some((c) => c.id === 'accuracy-1-clip'))!;
      const next = { ...structuredClone(clipOf(value, 'accuracy-1-clip')), id: 'next' };
      (track.clips as VideoClip[]).push({ ...next, start: 50_000, duration: 100 });
      expect(shown(value, played, 49_999)).toContain('accuracy-1-clip');
      expect(shown(value, played, 50_200)).not.toContain('accuracy-1-clip');
    });
  });

  describe('an edit on the picture of what is drawn past its end', () => {
    // The plays end at 39 s and 49 s of the video, where the elements are stored to end.
    const played = twoPlays(
      facts({ end: 40_000, failTime: 40_000 }),
      facts({ end: 50_000, failTime: 50_000 }),
    );
    const video = () => newVideo(played.first, played.others[0]!.facts);
    const clipOf = (value: EditTimeline, id: string) =>
      value.video
        .flatMap((track): VideoClip[] => track.clips)
        .find((clip): clip is ElementClip | FailClip => clip.id === id)!;
    const ctx = { ...CTX, facts: played, frameMs: FRAME };
    const drag = (id: string, at: number): TimelineEdit => ({
      op: 'monitorDrag',
      clips: [id],
      at,
      drag: { kind: 'move', delta: [10, 20] },
    });

    it.each([
      ['the dimmed half', 'fail', 45_000],
      ['an element of a play', 'accuracy-1-clip', 49_500],
      ['the comparison', 'comparison-clip', 50_000],
    ])('drags %s', (_name, id, at) => {
      const moved = clipOf(ok(video(), drag(id, at), ctx).timeline, id);
      expect(moved.transform.position.value).toEqual([10, 20]);
    });

    it('writes a keyframe at the last moment of the clip itself', () => {
      const value = video();
      const stored = clipOf(value, 'accuracy-1-clip');
      stored.transform.position.keys = [{ id: 'k1', at: 0, value: [0, 0], curve: 'hold' }];
      const set: TimelineEdit = {
        op: 'setProperty',
        clip: stored.id,
        property: 'position',
        at: 49_500,
        value: [10, 20],
      };
      for (const edit of [drag(stored.id, 49_500), set]) {
        const edited = ok(value, edit, ctx);
        const { keys } = clipOf(edited.timeline, stored.id).transform.position;
        expect(keys.map(({ at, value: to }) => [at, to])).toEqual([
          [0, [0, 0]],
          [stored.duration, [10, 20]],
        ]);
      }
    });

    it('refuses what is not drawn there', () => {
      const value = video();
      const refusal = /^Move the playhead onto /u;
      expect(refused(value, drag('accuracy-1-clip', 50_600), ctx)).toMatch(refusal);
      clipOf(value, 'accuracy-1-clip').disabled = true;
      expect(refused(value, drag('accuracy-1-clip', 49_500), ctx)).toMatch(refusal);
    });
  });

  it('makes the same element of each play apart', () => {
    const clip = element('e', 'hitError', 0, 1000);
    expect(lookKey(ofSecond(clip))).not.toBe(lookKey(clip));
    expect(lookKey(ofSecond(structuredClone(clip)))).toBe(lookKey(ofSecond(clip)));
  });

  it('gives two plays that start at one moment a key each, and nothing else differs', () => {
    const one = timeline({
      others: second(1000, 61_000),
      video: [
        videoTrack('v', [gameplay('g', 0, 1000, 61_000)]),
        videoTrack('hud', [element('e', 'score', 0, 60_000, { replay: { inPoint: 1000 } })]),
      ],
    });
    const other = structuredClone(one);
    for (const track of other.video)
      track.clips = track.clips.map((clip) => ofSecond(clip as never));
    const played = twoPlays(facts({}), facts({}));
    const [mine, theirs] = [one, other].map((value) =>
      planAt(input(value, { facts: played }), 5000),
    );
    expect(ofKind(mine!.layers, 'play')[0]).toMatchObject({ session: 'replay:1000' });
    expect(ofKind(theirs!.layers, 'play')[0]).toMatchObject({ session: 'replay:2:1000', play: 2 });
    expect(theirs).not.toEqual(mine);
    expect(unnamed(theirs)).toEqual(mine);
    expect(JSON.stringify(mine)).not.toContain('"play":1');
  });

  it('goes through each play by itself, and holds each at its own end', () => {
    const { reads } = advanceOf(sideBySide(), BOTH, 20_000);
    expect(reads).toEqual([
      { session: 'replay:-2000', time: 18_000 },
      { session: 'replay:2:-2000', play: 2, time: 18_000 },
    ]);
    const value = timeline({
      others: second(1000, 40_000),
      video: [
        videoTrack('one', [element('e1', 'score', 0, 60_000, { replay: { inPoint: 1000 } })]),
        videoTrack('two', [
          ofSecond(element('e2', 'score', 0, 60_000, { replay: { inPoint: 1000 } })),
        ]),
      ],
    });
    // The first play's pp and score go on after the second's last judgement.
    expect(planned(value, BOTH, 45_000).map((layer) => 'data' in layer && layer.data)).toEqual([
      { kind: 'replay', session: 'replay:1000', time: 46_000 },
      // Past its end its numbers still glide.
      { kind: 'replay', session: 'replay:2:1000', play: 2, time: 40_000, glideTime: 46_000 },
    ]);
  });

  it('holds what it goes through, and a transition, at the ends of the play each is of', () => {
    const past = timeline({
      others: second(5000, 40_000),
      video: [
        videoTrack('two', [
          ofSecond(element('e2', 'score', 0, 60_000, { replay: { inPoint: 5000 } })),
        ]),
      ],
    });
    expect(advanceOf(past, BOTH, 45_000).reads).toMatchObject([{ play: 2, time: 40_000 }]);
    const held = timeline({
      others: second(5000, 40_000),
      video: [
        videoTrack('one', [gameplay('g1', 0, 5000, 50_000)]),
        videoTrack('two', [ofSecond(gameplay('g2', 0, 5000, 50_000))]),
      ],
    });
    expect(planned(held, BOTH, 43_000)).toMatchObject([{ time: 48_000 }, { time: 40_000 }]);
    // Each side ends where its replay does, so neither has anything more to show.
    const joined = timeline({
      others: second(5000, 40_000),
      video: [
        videoTrack(
          'two',
          [
            ofSecond(gameplay('a', 0, 20_000, 40_000)),
            ofSecond(gameplay('b', 20_000, 5000, 30_000)),
          ],
          {
            transitions: [
              transition('t', 'crossDissolve', 400, {
                edge: 'join',
                left: 'a',
                right: 'b',
                align: 'center',
              }),
            ],
          },
        ),
      ],
    });
    const windows = (value: EditTimeline) =>
      unnamed(trackTransitions(value.video[0]!, 1, FRAME, value));
    expect(windows(joined)).toEqual(windows(alone(joined, 2)));
    expect(windows(joined)).not.toEqual(windows({ ...joined, others: second(1000, 61_000) }));
  });

  it('answers where a play is, and when its result is final, for the play it is asked for', () => {
    const value = sideBySide();
    value.video[2]!.clips[0]!.start = 12_000;
    value.video[2]!.clips[1]!.start = 47_000;
    expect([1, 2].map((play) => playfieldTimeAt(value, 14_000, play as PlayNumber))).toEqual([
      12_000, 7000,
    ]);
    expect([1, 2].map((play) => playMomentAt(value, 70_000, play as PlayNumber))).toEqual([
      61_000, 40_000,
    ]);
    expect([1, 2].map((play) => finalFromOf(BOTH, value, play as PlayNumber))).toEqual([
      59_000, 40_000,
    ]);
    expect(() => finalFromOf(factsAlone(BOTH, 1), value, 2)).toThrow(RangeError);
    expect(() => playMomentAt(alone(value, 1), 0, 2)).not.toThrow();
  });
});
