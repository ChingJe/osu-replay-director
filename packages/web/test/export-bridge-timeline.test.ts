import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  defaultLayout,
  timelineFromProgram,
} from '@ord/core';
import type { ProgramSettings, Segment } from '@ord/core';
import { editTimelineProblem, timelineEnd } from '@ord/core/edit';
import type { EditTimeline, GameplayClip, PlayFacts } from '@ord/core/edit';
import { bridgeTimeline, rulesOf } from '../src/export/bridge-timeline.ts';

const FACTS: PlayFacts = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1.5 },
  previewTime: 30_000,
  songLength: 120_000,
};
const FRAME = 1000 / 60;

function bridge(settings: Partial<ProgramSettings>, facts: PlayFacts = FACTS): EditTimeline {
  const layout = defaultLayout();
  const timeline = bridgeTimeline({
    timeline: timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, ...settings }),
    layout,
    facts,
    frameMs: FRAME,
  });
  expect(editTimelineProblem(timeline, { layout, assets: [] })).toBeNull();
  return timeline;
}

function gameplay(timeline: EditTimeline): GameplayClip[] {
  return timeline.video
    .find((track) => track.id === 'main')!
    .clips.filter((clip): clip is GameplayClip => clip.kind === 'gameplay');
}

const segment = (start: number, end: number, kind: Segment['transition']['kind'] = 'cut') => ({
  start,
  end,
  transition: { ...DEFAULT_TRANSITION, kind },
});

describe('bridgeTimeline', () => {
  it('lays out the whole play between the cards when no part is chosen', () => {
    const timeline = bridge({});
    const [whole, ...rest] = gameplay(timeline);
    expect(rest).toEqual([]);
    expect([whole!.inPoint, whole!.outPoint]).toEqual([1000, 61_000]);
    expect(timeline.clockRate).toBe(1.5);
    // Two cards of 5 s, the play at DT, the results of 9 s.
    expect(timelineEnd(timeline)).toBeCloseTo(10_000 + 60_000 / 1.5 + 9000, 6);
  });

  it('takes the cards, the music and the HUD across cuts from the studio’s choices', () => {
    const rules = rulesOf({
      ...DEFAULT_PROGRAM_SETTINGS,
      hudContinuity: 'hide',
      intro: {
        playerCard: { enabled: false, durationMs: 2000 },
        beatmapCard: { enabled: true, durationMs: 3000 },
        music: 'none',
      },
      outro: { results: { enabled: false, durationMs: 4000 }, music: 'none' },
    });
    expect(rules.hudContinuity).toBe('hide');
    expect(rules.intro).toEqual({
      playerCard: { enabled: false, duration: 2000 },
      beatmapCard: { enabled: true, duration: 3000 },
      music: 'none',
    });
    expect(rules.outro).toEqual({ results: { enabled: false, duration: 4000 }, music: 'none' });
    const timeline = bridge({
      hudContinuity: 'hide',
      intro: {
        playerCard: { enabled: false, durationMs: 2000 },
        beatmapCard: { enabled: true, durationMs: 3000 },
        music: 'none',
      },
      outro: { results: { enabled: false, durationMs: 4000 }, music: 'none' },
    });
    expect(timeline.hudContinuity).toBe('hide');
    expect(timelineEnd(timeline)).toBeCloseTo(3000 + 60_000 / 1.5, 6);
    expect(
      timeline.audio.flatMap((track) => track.clips).some((clip) => clip.kind === 'song'),
    ).toBe(false);
  });

  it('cuts the parts out of the play, each with its transition, and the sound and elements follow', () => {
    const timeline = bridge({
      segments: [
        segment(5000, 20_000, 'crossfade'),
        segment(30_000, 40_000, 'fade'),
        segment(50_000, 60_000),
      ],
    });
    const clips = gameplay(timeline);
    expect(clips).toHaveLength(3);
    const near = (clip: GameplayClip, from: number, to: number) => {
      expect(clip.inPoint).toBeCloseTo(from, 6);
      expect(clip.outPoint).toBeCloseTo(to, 6);
    };
    near(clips[0]!, 5000, 20_000);
    near(clips[1]!, 30_000, 40_000);
    near(clips[2]!, 50_000, 60_000);
    // The studio's transition after a part is the join into the next.
    expect(clips[0]!.transitionIn).toBeNull();
    expect(clips[1]!.transitionIn).toMatchObject({
      kind: 'crossfade',
      durationMs: DEFAULT_TRANSITION.crossfadeMs,
    });
    expect(clips[2]!.transitionIn).toMatchObject({
      kind: 'fade',
      durationMs: DEFAULT_TRANSITION.fadeMs,
    });
    // The kept parts lie end to end.
    expect(clips[1]!.start).toBeCloseTo(clips[0]!.start + 15_000 / 1.5, 3);
    expect(clips[2]!.start).toBeCloseTo(clips[1]!.start + 10_000 / 1.5, 3);
    // Their sound follows (linked, same range), and the results card follows the last part.
    const sounds = timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    expect(
      sounds
        .map((clip) => (clip.part === 'play' ? [clip.inPoint, clip.outPoint] : null))
        .filter(Boolean),
    ).toHaveLength(3);
    expect(timelineEnd(timeline)).toBeCloseTo(10_000 + 35_000 / 1.5 + 9000, 3);
  });

  it('turns a card and a fast-forward of the studio into a time jump and a fast-forward', () => {
    const settings: ProgramSettings = {
      ...DEFAULT_PROGRAM_SETTINGS,
      segments: [
        {
          start: 2000,
          end: 10_000,
          transition: { ...DEFAULT_TRANSITION, kind: 'card', cardMs: 1800 },
        },
        {
          start: 30_000,
          end: 40_000,
          transition: { ...DEFAULT_TRANSITION, kind: 'fastForward', speed: 8 },
        },
        segment(50_000, 60_000),
      ],
    };
    const clips = gameplay(bridge(settings));
    expect(clips[1]!.transitionIn).toEqual({ kind: 'timeJump', durationMs: 1800 });
    expect(clips[2]!.transitionIn).toEqual({ kind: 'fastForward', speed: 8 });
  });

  it('keeps the whole play when no chosen part is in it', () => {
    const clips = gameplay(bridge({ segments: [segment(0, 400)] }));
    expect(clips).toHaveLength(1);
    expect([clips[0]!.inPoint, clips[0]!.outPoint]).toEqual([1000, 61_000]);
  });

  it('clamps a part to the play and cuts a play that fails where it fails', () => {
    const failing: PlayFacts = {
      ...FACTS,
      play: { start: 1000, end: 31_000, failTime: 31_000, clockRate: 1.5 },
    };
    const timeline = bridge({ segments: [segment(0, 12_000), segment(20_000, 99_000)] }, failing);
    const clips = gameplay(timeline);
    expect(clips).toHaveLength(2);
    expect(clips[0]!.inPoint).toBe(1000);
    expect(clips[1]!.outPoint).toBeCloseTo(31_000, 6);
    // The failure effect follows the last part.
    const main = timeline.video.find((track) => track.id === 'main')!;
    expect(main.clips.some((clip) => clip.kind === 'fail')).toBe(true);
  });

  it('puts every cut on a frame of the video', () => {
    const timeline = bridge({ segments: [segment(5003, 20_011), segment(30_007, 40_009)] });
    const grid = (ms: number) => Math.abs(ms / FRAME - Math.round(ms / FRAME));
    for (const clip of gameplay(timeline)) expect(grid(clip.start)).toBeLessThan(1e-6);
  });

  it('cuts a gap shorter than the shortest part, which the editor could not split out', () => {
    const timeline = bridge({ segments: [segment(5000, 20_000), segment(20_450, 30_000)] });
    const clips = gameplay(timeline);
    expect(clips).toHaveLength(2);
    expect(clips[0]!.outPoint).toBeCloseTo(20_000, 6);
    expect(clips[1]!.inPoint).toBeCloseTo(20_450, 1);
    expect(clips[1]!.start).toBeCloseTo(clips[0]!.start + 15_000 / 1.5, 3);
  });

  it('moves everything after a cut with it: elements of the results card, music, cards', () => {
    const timeline = bridge({ segments: [segment(5000, 20_000), segment(40_000, 50_000)] });
    const main = timeline.video.find((track) => track.id === 'main')!;
    const spans = main.clips.map((clip) => ({
      kind: clip.kind,
      start: clip.start,
      end:
        clip.start +
        (clip.kind === 'gameplay'
          ? (clip.outPoint - clip.inPoint) / 1.5
          : (clip as { duration: number }).duration),
    }));
    // The main track is one piece from the first card to the results.
    for (let i = 1; i < spans.length; i++)
      expect(spans[i]!.start).toBeCloseTo(spans[i - 1]!.end, 3);
    const end = spans.at(-1)!.end;
    for (const track of timeline.video) {
      if (track.id === 'main') continue;
      for (const clip of track.clips) {
        const length = clip.kind === 'element' ? clip.duration : 0;
        // No element runs past the video, or into a part the main track no longer has.
        expect(clip.start + length).toBeLessThanOrEqual(end + 1e-3);
      }
    }
    const songs = timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'song');
    expect(songs.length).toBeGreaterThan(0);
    for (const song of songs) expect(song.start + song.duration).toBeLessThanOrEqual(end + 1e-3);
  });

  it('cuts at the end of a play that does not end on a frame', () => {
    const odd: PlayFacts = { ...FACTS, play: { ...FACTS.play, end: 61_000.5 } };
    const timeline = bridge({ segments: [segment(5000, 20_000)] }, odd);
    const [clip] = gameplay(timeline);
    expect(clip!.outPoint).toBeCloseTo(20_000, 3);
    expect(timelineEnd(timeline)).toBeGreaterThan(0);
  });
});
