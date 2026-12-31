import { describe, expect, it } from 'vitest';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay, fitTimelineToPlayWithMap } from '../src/edit/fit-play.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { onePlay, playsDuration } from '../src/edit/plays.ts';
import type { PlayNumber, PlaysFacts } from '../src/edit/plays.ts';
import { replayClipOrigin } from '../src/edit/replay.ts';
import type { ReplayClip } from '../src/edit/replay.ts';
import { random } from '../../../test-support/random.ts';
import { element, facts, gameplay, playAudio, song, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX } from './edit-ops-fixtures.ts';
import {
  alone,
  BOTH,
  factsAlone,
  FIRST_TRACKS,
  newVideo,
  ofSecond,
  SECOND_TRACKS,
  sideBySide,
  twoPlays,
} from './two-plays-fixtures.ts';

const SECOND = BOTH.others[0]!.facts;

const played = (own: PlayFacts, change: Partial<PlayFacts['play']>): PlayFacts => ({
  ...own,
  play: { ...own.play, ...change },
});

const clipsOf = (value: EditTimeline, tracks: readonly string[]): (VideoClip | AudioClip)[] =>
  [...value.video, ...value.audio]
    .filter((track) => tracks.includes(track.id))
    .flatMap((track) => track.clips as (VideoClip | AudioClip)[]);

/** The clips that go with their own play alone: an element lasts as long as the plays. */
const withThePlay = (clips: readonly (VideoClip | AudioClip)[]) =>
  clips.filter((clip) => clip.kind !== 'element');

const startOf = (value: EditTimeline, id: string): number => clipOf(value, id)!.start;

describe('fitting a time line with two plays', () => {
  it.each<[string, PlayNumber, PlaysFacts]>([
    ['the first ends sooner', 1, twoPlays(played(BOTH.first, { end: 51_000 }), SECOND)],
    [
      'the second fails sooner',
      2,
      twoPlays(BOTH.first, played(SECOND, { end: 30_000, failTime: 30_000 })),
    ],
    ['the second passes', 2, twoPlays(BOTH.first, played(SECOND, { end: 61_000, failTime: null }))],
  ])('moves only the clips of the play that changed: %s', (_, play, now) => {
    const value = sideBySide();
    const before = JSON.stringify(value);
    const fitted = fitTimelineToPlay(value, now);
    expect(JSON.stringify(value)).toBe(before);
    const [own, other] = play === 1 ? [FIRST_TRACKS, SECOND_TRACKS] : [SECOND_TRACKS, FIRST_TRACKS];
    expect(withThePlay(clipsOf(fitted, other))).toEqual(withThePlay(clipsOf(value, other)));
    expect(withThePlay(clipsOf(fitted, own))).not.toEqual(withThePlay(clipsOf(value, own)));
    const expected = fitTimelineToPlay(alone(value, play), factsAlone(now, play));
    const found = alone(fitted, play);
    for (const tracks of [found.video, found.audio, expected.video, expected.audio]) {
      for (const track of tracks) track.clips = track.clips.filter(({ kind }) => kind !== 'element');
    }
    expect(found).toEqual(expected);
  });

  it('keeps the elements of both plays as long as the plays last', () => {
    const [failed, passed] = [facts({ end: 30_000, failTime: 30_000 }), facts({})];
    const value = newVideo(failed, passed);
    const ids = ['accuracy-1-clip', 'player-info-1-clip', 'accuracy-2-clip', 'comparison-clip'];
    const lengths = (timeline: EditTimeline) =>
      ids.map((id) => {
        const clip = clipOf(timeline, id) as ElementClip;
        return [clip.start, clip.duration, clip.replay!.inPoint];
      });
    expect(lengths(value)).toEqual(ids.map(() => [0, 60_000, 1000]));
    // The play that goes on ends later: what shows the failed one ends with it.
    const longer = fitTimelineToPlay(value, twoPlays(failed, facts({ end: 71_000 })));
    expect(lengths(longer)).toEqual(ids.map(() => [0, 70_000, 1000]));
    const sooner = fitTimelineToPlay(value, twoPlays(failed, facts({ end: 51_000 })));
    expect(lengths(sooner)).toEqual(ids.map(() => [0, 50_000, 1000]));
  });

  it('keeps the plays in step when the start of one moves', () => {
    const value = sideBySide();
    const second = fitTimelineToPlay(value, twoPlays(BOTH.first, played(SECOND, { start: 9000 })));
    expect(clipsOf(second, FIRST_TRACKS)).toEqual(clipsOf(value, FIRST_TRACKS));
    expect(clipOf(second, 'g2')).toMatchObject({ start: 11_000, inPoint: 9000 });
    // The element of the second play reads the plays as a whole, which begin where they did.
    expect(['s2', 'e2', 'f2', 'card'].map((id) => startOf(second, id))).toEqual([
      11_000, 7000, 42_000, 63_000,
    ]);
    // Nothing is left before 5 s of the beatmap: the video starts there, and the song with it.
    const first = fitTimelineToPlay(value, twoPlays(played(BOTH.first, { start: 9000 }), SECOND));
    expect(clipOf(first, 'g1')).toMatchObject({ start: 7000, inPoint: 9000 });
    expect(clipOf(first, 'g2')).toMatchObject({ start: 3000, inPoint: 5000 });
    expect(['s1', 'e1', 's2', 'e2', 'f2', 'card'].map((id) => startOf(first, id))).toEqual([
      3000, 3000, 3000, 3000, 38_000, 59_000,
    ]);
  });

  it('keeps the card and its song after the play that ends last', () => {
    const value = sideBySide();
    const cardAt = (now: PlaysFacts) => {
      const fitted = fitTimelineToPlay(value, now);
      expect(startOf(fitted, 'm1')).toBe(startOf(fitted, 'card'));
      return startOf(fitted, 'card');
    };
    expect(cardAt(twoPlays(BOTH.first, played(SECOND, { end: 30_000, failTime: 30_000 })))).toBe(
      63_000,
    );
    expect(cardAt(twoPlays(played(BOTH.first, { end: 51_000 }), SECOND))).toBe(53_000);
    // Now the second ends last, at 42 s.
    expect(cardAt(twoPlays(played(BOTH.first, { end: 31_000 }), SECOND))).toBe(42_000);
    expect(cardAt(twoPlays(BOTH.first, played(SECOND, { end: 71_000, failTime: null })))).toBe(
      73_000,
    );
  });

  it('keeps what lies beside the plays in step with them', () => {
    const value = sideBySide();
    value.others![0]!.playExtent.end = 71_000;
    value.video[2]!.clips = [ofSecond(gameplay('g2', 7000, 5000, 71_000))];
    value.audio[1]!.clips = [];
    value.audio[2]!.clips = [song('m1', 40_000, 38_000, 4000, 'play')];
    value.links = value.links.filter((link) => !['link-f2', 'link-g2'].includes(link.id));
    const songAt = (first: number, other: number): number =>
      startOf(
        fitTimelineToPlay(
          value,
          twoPlays(
            played(BOTH.first, { start: first }),
            played(SECOND, { start: other, end: 71_000, failTime: null }),
          ),
        ),
        'm1',
      );
    // The first moment left goes from 1 s of the beatmap to 5 s; in the other case it stays.
    expect(songAt(9000, 5000)).toBe(36_000);
    expect(songAt(1000, 9000)).toBe(40_000);
  });

  describe('when the starts of both plays move', () => {
    /** Both plays from 1 s to 61 s, the second trimmed to begin 9 s later, in step with the first. */
    function trimmed(lower: 'first' | 'second' = 'first'): EditTimeline {
      const value = sideBySide();
      value.others![0]!.playExtent = { start: 1000, end: 61_000 };
      value.video[2]!.clips = [ofSecond(gameplay('g2', 12_000, 10_000, 61_000))];
      value.audio[1]!.clips = [ofSecond(playAudio('s2', 12_000, 10_000, 61_000))];
      value.links = value.links.filter((link) => link.id !== 'link-f2');
      if (lower === 'second') value.video.splice(1, 2, value.video[2]!, value.video[1]!);
      return value;
    }
    const from = (first: number, second = first) =>
      twoPlays(played(BOTH.first, { start: first }), played(BOTH.first, { start: second }));
    const originsOf = (value: EditTimeline): number[] =>
      ['g1', 'g1b', 'e1', 'g2', 'e2'].map((id) =>
        replayClipOrigin(clipOf(value, id) as ReplayClip, 1),
      );

    it.each(['first', 'second'] as const)('keeps them in step, the %s lower', (lower) => {
      const value = trimmed(lower);
      expect(new Set(originsOf(value))).toEqual(new Set([-2000]));
      const later = fitTimelineToPlay(value, from(6000));
      expect(new Set(originsOf(later))).toEqual(new Set([3000]));
      expect(['g1', 'g2', 's2', 'card'].map((id) => startOf(later, id))).toEqual([
        3000, 7000, 7000, 58_000,
      ]);
      const back = fitTimelineToPlay(later, from(1000));
      expect(new Set(originsOf(back))).toEqual(new Set([-2000]));
      expect(startOf(back, 'card')).toBe(63_000);
    });

    it('keeps them in step when one starts later than the other', () => {
      const now = twoPlays(played(BOTH.first, { start: 6000 }), played(SECOND, { start: 10_000 }));
      const fitted = fitTimelineToPlay(sideBySide(), now);
      expect(new Set(originsOf(fitted))).toEqual(new Set([3000]));
      expect(clipOf(fitted, 'g2')).toMatchObject({ start: 7000, inPoint: 10_000 });
      expect(startOf(fitted, 'f2')).toBe(37_000);
    });

    it('keeps them in step when the first is cut inside what goes', () => {
      const value = trimmed();
      value.video[1]!.clips = [
        gameplay('g1', 3000, 1000, 3000),
        gameplay('g1b', 5000, 3000, 61_000),
      ];
      value.video[1]!.transitions = [];
      value.video[2]!.clips = [ofSecond(gameplay('g2', 3000, 1000, 61_000))];
      const fitted = fitTimelineToPlay(value, from(6000));
      expect(clipOf(fitted, 'g1')).toMatchObject({ disabled: true });
      expect(clipOf(fitted, 'g1b')).toMatchObject({ inPoint: 6000 });
      expect(clipOf(fitted, 'g2')).toMatchObject({
        inPoint: 6000,
        start: startOf(fitted, 'g1b'),
      });
    });

    it('keeps every clip that shows something in step, however the plays are cut', () => {
      const r = random(812);
      const context = { ...CTX, facts: from(6000) };
      let moved = 0;
      for (let round = 0; round < 300; round++) {
        let value = trimmed(r() < 0.5 ? 'first' : 'second');
        const start = 5000 + Math.round(r() * 10) * 500;
        value = fitTimelineToPlay(value, from(start));
        for (let step = 0; step < 6; step++) {
          const readers = [...FIRST_TRACKS, ...SECOND_TRACKS].flatMap((id) => clipsOf(value, [id]));
          const clip = readers[Math.floor(r() * readers.length)]!;
          const to = clip.start + Math.round(r() * 400) * 20;
          const edit =
            r() < 0.5
              ? ({ op: 'split', at: to } as const)
              : { op: 'trim' as const, edge: 'start' as const, to };
          const result = applyEdit(value, { ...edit, clips: [clip.id], alone: r() < 0.5 }, context);
          if (result.ok) value = result.timeline;
        }
        const now = 1000 + Math.round(r() * 20) * 500;
        const fitted = fitTimelineToPlay(value, from(now));
        const clips = [...FIRST_TRACKS, ...SECOND_TRACKS]
          .flatMap((id) => clipsOf(fitted, [id]))
          .filter((clip) => !clip.disabled);
        if (now === start) continue;
        const origins = clips.map((clip) => {
          const inPoint =
            clip.kind === 'element' ? clip.replay!.inPoint : (clip as PlayfieldClip).inPoint;
          return Math.round(inPoint - clip.start);
        });
        expect(new Set(origins).size, `round ${round}: ${start} to ${now}`).toBe(1);
        moved++;
      }
      expect(moved).toBeGreaterThan(250);
    });

    it('goes by the first moment that either play still shows', () => {
      const value = trimmed();
      // The second begins at 10 s of the beatmap whether its replay starts at 3 s or at 6 s.
      for (const start of [3000, 6000]) {
        expect(originsOf(fitTimelineToPlay(value, from(6000, start)))).toEqual([
          3000, 3000, 3000, 3000, 3000,
        ]);
      }
      expect(originsOf(fitTimelineToPlay(value, from(3000, 6000)))).toEqual([0, 0, 0, 0, 0]);
    });

    it('keeps the distance of two plays that are not in step', () => {
      const value = trimmed();
      for (const id of ['g2', 's2', 'e2']) clipOf(value, id)!.start += 20_000;
      const fitted = fitTimelineToPlay(value, from(6000));
      expect(originsOf(value)).toEqual([-2000, -2000, -2000, -22_000, -22_000]);
      expect(originsOf(fitted)).toEqual([3000, 3000, 3000, -17_000, -17_000]);
      expect(startOf(fitted, 's2')).toBe(27_000);
    });
  });

  it('leaves a caption with the card it lies on', () => {
    const value = sideBySide();
    value.others![0]!.playExtent.end = 61_000;
    value.video[2]!.clips = [ofSecond(gameplay('g2', 7000, 5000, 61_000))];
    value.audio[1]!.clips = [];
    value.links = value.links.filter((link) => !['link-f2', 'link-g2'].includes(link.id));
    value.video.push(videoTrack('captions', [element('text', 'text', 63_000, 2000)]));
    const startsWith = (first: number, other: number) => {
      const fitted = fitTimelineToPlay(
        value,
        twoPlays(
          played(BOTH.first, { end: first }),
          played(SECOND, { end: other, failTime: null }),
        ),
      );
      return [startOf(fitted, 'card'), startOf(fitted, 'text')];
    };
    expect(startsWith(51_000, 61_000)).toEqual([63_000, 63_000]);
    expect(startsWith(51_000, 56_000)).toEqual([58_000, 58_000]);
  });

  it('takes the plays to a new rate together', () => {
    const value = sideBySide();
    const now = twoPlays(
      played(BOTH.first, { clockRate: 1.5, end: 62_000 }),
      played(SECOND, { clockRate: 1.5 }),
    );
    const { timeline, map } = fitTimelineToPlayWithMap(value, now);
    expect(timeline.clockRate).toBe(1.5);
    expect(timeline.playExtent).toEqual({ start: 1000, end: 62_000 });
    expect(timeline.others![0]!.playExtent).toEqual({ start: 5000, end: 40_000 });
    const origins = ['g1', 'g1b', 'g2', 'e1', 'e2'].map((id) =>
      replayClipOrigin(clipOf(timeline, id) as ReplayClip, 1.5),
    );
    for (const origin of origins) expect(origin).toBeCloseTo(-3500, 3);
    expect(map(33_000)).toBeCloseTo(23_000, 3);
  });

  it('refuses plays of two rates, and a play without facts', () => {
    const two = twoPlays(BOTH.first, played(SECOND, { clockRate: 1.5 }));
    expect(() => fitTimelineToPlay(sideBySide(), two)).toThrow('one clock rate');
    expect(() => fitTimelineToPlay(sideBySide(), onePlay(BOTH.first))).toThrow('play 2');
  });

  it('lasts from the first start to the last end', () => {
    expect(playsDuration(onePlay(BOTH.first))).toBe(60_000);
    expect(playsDuration(BOTH)).toBe(60_000);
    expect(
      playsDuration(
        twoPlays(facts({ start: 5000, end: 40_000, clockRate: 1.5 }), {
          ...BOTH.first,
          play: { ...BOTH.first.play, clockRate: 1.5 },
        }),
      ),
    ).toBe(40_000);
    expect(playsDuration(twoPlays(played(BOTH.first, { failTime: 20_000 }), SECOND))).toBe(39_000);
  });
});
