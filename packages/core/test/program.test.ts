import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  buildProgram,
  clipIndexAt,
  programFrameAt,
} from '../src/index.ts';
import type {
  PlayExtent,
  ProgramClip,
  ProgramFrame,
  ProgramSettings,
  ProgramTimeline,
  Segment,
  Transition,
} from '../src/index.ts';

/** A play of 100 s (beatmap time 0–100,000) that does not fail, at rate 1. */
const PLAY: PlayExtent = { start: 0, end: 100_000, failTime: null, clockRate: 1 };

/** The default settings with `changes`, and without intro and outro unless asked for. */
function settings(changes: Partial<ProgramSettings> = {}, scenes = false): ProgramSettings {
  const base = structuredClone(DEFAULT_PROGRAM_SETTINGS) as ProgramSettings;
  if (!scenes) {
    base.intro.playerCard.enabled = false;
    base.intro.beatmapCard.enabled = false;
    base.outro.results.enabled = false;
  }
  return { ...base, ...changes };
}

function transition(changes: Partial<Transition> = {}): Transition {
  return { ...DEFAULT_TRANSITION, ...changes };
}

function segment(start: number, end: number, changes: Partial<Transition> = {}): Segment {
  return { start, end, transition: transition(changes) };
}

/** The clips as `kind:length` (transitions by what plays), for compact expectations. */
function shape(timeline: ProgramTimeline): string[] {
  return timeline.clips.map((clip) => {
    const name =
      clip.kind === 'scene' ? clip.scene : clip.kind === 'transition' ? clip.transition : clip.kind;
    return `${name}:${Math.round(clip.duration * 1000) / 1000}`;
  });
}

/** Every clip starts where the one before ends, and the total is the end of the last. */
function expectContiguous(timeline: ProgramTimeline): void {
  let at = 0;
  for (const clip of timeline.clips) {
    expect(clip.start).toBeCloseTo(at, 9);
    expect(clip.duration).toBeGreaterThanOrEqual(0);
    at = clip.start + clip.duration;
  }
  expect(timeline.durationMs).toBeCloseTo(at, 9);
}

/** The beatmap time a frame shows (of a crossfade, the side that shows most); null off the play. */
function shownTime(frame: ProgramFrame): number | null {
  switch (frame.kind) {
    case 'gameplay':
    case 'fade':
    case 'fastForward':
    case 'card':
      return frame.time;
    case 'crossfade':
      return frame.mix < 0.5 ? frame.from : frame.to;
    default:
      return null;
  }
}

/**
 * At every boundary between clips that show the play, the frame just before it shows the beatmap
 * time the frame at it does, except across a cut and into a time skip card, which jump from the
 * end of one segment (`from`) to the start of the next (`to`); the failure effect starts where
 * the play stopped.
 */
function expectSeamless(timeline: ProgramTimeline): void {
  const epsilon = 1e-4;
  timeline.clips.forEach((clip, i) => {
    const previous = timeline.clips[i - 1];
    if (previous === undefined || clip.duration === 0) return;
    const before = shownTime(programFrameAt(timeline, clip.start - epsilon));
    const at = shownTime(programFrameAt(timeline, clip.start));
    if (clip.kind === 'failEffect') {
      expect(before).toBeCloseTo(clip.at, 2);
      return;
    }
    if (before === null || at === null) return;
    const jump =
      previous.kind === 'transition' && previous.duration === 0
        ? previous
        : clip.kind === 'transition' && clip.transition === 'card'
          ? clip
          : null;
    if (jump) {
      expect(before).toBeCloseTo(jump.from, 2);
      expect(at).toBeCloseTo(jump.to, 2);
    } else {
      expect(Math.abs(before - at)).toBeLessThan(0.01);
    }
  });
}

function gameplay(clip: ProgramClip | undefined): Extract<ProgramClip, { kind: 'gameplay' }> {
  if (clip?.kind !== 'gameplay') throw new Error(`not a gameplay clip: ${clip?.kind}`);
  return clip;
}

describe('buildProgram', () => {
  it('keeps the whole play between the intro and the outro by default', () => {
    const timeline = buildProgram(DEFAULT_PROGRAM_SETTINGS, PLAY);
    expect(shape(timeline)).toEqual([
      'playerCard:5000',
      'beatmapCard:5000',
      'gameplay:100000',
      'results:9000',
    ]);
    expect(timeline.durationMs).toBe(119_000);
    expect(gameplay(timeline.clips[2])).toMatchObject({ from: 0, to: 100_000, segment: 0 });
    expect(timeline.hudContinuity).toBe('continue');
    expect(timeline.play).toEqual(PLAY);
    expectContiguous(timeline);
  });

  it('leaves out the scenes that are off', () => {
    const only = settings({}, true);
    only.intro.playerCard.enabled = false;
    only.outro.results.durationMs = 2000;
    expect(shape(buildProgram(only, PLAY))).toEqual([
      'beatmapCard:5000',
      'gameplay:100000',
      'results:2000',
    ]);
    expect(shape(buildProgram(settings(), PLAY))).toEqual(['gameplay:100000']);
  });

  it('plays gameplay at the clock rate', () => {
    const timeline = buildProgram(
      settings({ segments: [segment(15_000, 30_000), segment(60_000, 75_000)] }),
      { ...PLAY, clockRate: 1.5 },
    );
    expect(shape(timeline)).toEqual(['gameplay:10000', 'cut:0', 'gameplay:10000']);
    const second = gameplay(timeline.clips[2]);
    expect(second).toMatchObject({ start: 10_000, from: 60_000, to: 75_000, segment: 1 });
  });

  it('gives every kind of transition its length', () => {
    const kinds: [Partial<Transition>, string][] = [
      [{ kind: 'cut' }, 'cut:0'],
      [{ kind: 'fade', fadeMs: 1200 }, 'fade:1200'],
      [{ kind: 'crossfade', crossfadeMs: 900 }, 'crossfade:900'],
      // 30 s skipped at 16×: 1,875 ms.
      [{ kind: 'fastForward', speed: 16 }, 'fastForward:1875'],
      [{ kind: 'fastForward', speed: 32 }, 'fastForward:937.5'],
      [{ kind: 'card', cardMs: 2500 }, 'card:2500'],
    ];
    for (const [change, expected] of kinds) {
      const timeline = buildProgram(
        settings({ segments: [segment(10_000, 20_000, change), segment(50_000, 60_000)] }),
        PLAY,
      );
      expect(shape(timeline)).toEqual(['gameplay:10000', expected, 'gameplay:10000']);
      const clip = timeline.clips[1];
      expect(clip).toMatchObject({ kind: 'transition', from: 20_000, to: 50_000 });
      if (clip?.kind === 'transition') expect(clip.settings).toEqual(transition(change));
      expectContiguous(timeline);
    }
  });

  it('keeps every length of a transition, whatever its kind', () => {
    const own = transition({ kind: 'card', fadeMs: 2000, crossfadeMs: 2500, speed: 8 });
    const timeline = buildProgram(
      settings({
        segments: [{ start: 0, end: 10_000, transition: own }, segment(20_000, 30_000)],
      }),
      PLAY,
    );
    const clip = timeline.clips[1];
    expect(clip?.kind === 'transition' && clip.settings).toEqual(own);
    // A copy: the time line does not share the settings' objects.
    expect(clip?.kind === 'transition' && clip.settings).not.toBe(own);
  });

  it('makes a fast-forward over a short gap a cut, and keeps the shortest fast-forward', () => {
    const short = buildProgram(
      settings({
        segments: [segment(0, 10_000, { kind: 'fastForward' }), segment(10_900, 20_000)],
      }),
      PLAY,
    );
    expect(shape(short)).toEqual(['gameplay:10000', 'cut:0', 'gameplay:9100']);
    // A gap of 1,000 video ms is long enough; at rate 1.5 it takes 1,500 beatmap ms.
    const fast = buildProgram(
      settings({
        segments: [segment(0, 10_000, { kind: 'fastForward', speed: 32 }), segment(11_500, 20_000)],
      }),
      { ...PLAY, clockRate: 1.5 },
    );
    expect(shape(fast)[1]).toBe('fastForward:400');
    const tooShort = buildProgram(
      settings({
        segments: [segment(0, 10_000, { kind: 'fastForward' }), segment(11_400, 20_000)],
      }),
      { ...PLAY, clockRate: 1.5 },
    );
    expect(shape(tooShort)[1]).toBe('cut:0');
  });

  it('shortens a crossfade to the shorter of the segments it joins', () => {
    const timeline = buildProgram(
      settings({
        segments: [
          segment(0, 10_000, { kind: 'crossfade', crossfadeMs: 3000 }),
          segment(20_000, 21_000),
        ],
      }),
      PLAY,
    );
    expect(shape(timeline)).toEqual(['gameplay:10000', 'crossfade:1000', 'gameplay:1000']);
  });

  it('clamps segments to the play, dropping those outside it', () => {
    const play: PlayExtent = { start: -2000, end: 50_000, failTime: null, clockRate: 1 };
    const timeline = buildProgram(
      settings({
        segments: [segment(-5000, 10_000), segment(45_000, 60_000), segment(70_000, 80_000)],
      }),
      play,
    );
    expect(shape(timeline)).toEqual(['gameplay:12000', 'cut:0', 'gameplay:5000']);
    expect(gameplay(timeline.clips[0])).toMatchObject({ from: -2000, to: 10_000, segment: 0 });
    expect(gameplay(timeline.clips[2])).toMatchObject({ from: 45_000, to: 50_000, segment: 1 });
  });

  it('refuses segments of which none reaches into the play', () => {
    expect(() => buildProgram(settings({ segments: [segment(200_000, 210_000)] }), PLAY)).toThrow(
      /No segment is inside the play/,
    );
  });

  describe('a failed play', () => {
    const failed: PlayExtent = { start: 0, end: 40_000, failTime: 40_000, clockRate: 1 };

    it('ends with the failure effect and card instead of the outro', () => {
      const timeline = buildProgram(settings({}, true), failed);
      expect(shape(timeline)).toEqual([
        'playerCard:5000',
        'beatmapCard:5000',
        'gameplay:40000',
        'failEffect:1500',
        'failCard:4500',
      ]);
      expect(timeline.clips[3]).toMatchObject({ kind: 'failEffect', style: 'freeze', at: 40_000 });
      expectContiguous(timeline);
    });

    it('shows the outro after the card only when asked to', () => {
      const own = settings({}, true);
      own.failure = { ...own.failure, continueToOutro: true, showCard: false, style: 'classic' };
      const timeline = buildProgram(own, failed);
      expect(shape(timeline).slice(2)).toEqual([
        'gameplay:40000',
        'failEffect:1500',
        'results:9000',
      ]);
      expect(timeline.clips[3]).toMatchObject({ style: 'classic' });
    });

    it('ends a segment across the fail there and drops those after it', () => {
      const timeline = buildProgram(
        settings({
          segments: [segment(5000, 15_000), segment(30_000, 60_000), segment(70_000, 80_000)],
        }),
        failed,
      );
      expect(shape(timeline)).toEqual([
        'gameplay:10000',
        'cut:0',
        'gameplay:10000',
        'failEffect:1500',
        'failCard:4500',
      ]);
      expect(gameplay(timeline.clips[2]).to).toBe(40_000);
    });

    it('drops segments after the fail even when the extent goes on', () => {
      const timeline = buildProgram(
        settings({ segments: [segment(5000, 15_000), segment(50_000, 60_000)] }),
        { ...failed, end: 100_000 },
      );
      expect(shape(timeline)).toEqual(['gameplay:10000']);
    });

    it('refuses segments that are all after the fail', () => {
      const segments = [segment(50_000, 60_000), segment(70_000, 80_000)];
      expect(() => buildProgram(settings({ segments }), { ...failed, end: 100_000 })).toThrow(
        /Every segment is after the fail/,
      );
      // Touching the fail is after it too: nothing of the play is kept.
      expect(() =>
        buildProgram(settings({ segments }), { ...failed, end: 100_000, failTime: 50_000 }),
      ).toThrow(/Every segment is after the fail/);
    });

    it('goes to the outro when the fail is in a skipped part', () => {
      const timeline = buildProgram(
        settings({ segments: [segment(5000, 15_000), segment(20_000, 30_000)] }, true),
        failed,
      );
      expect(shape(timeline).slice(2)).toEqual([
        'gameplay:10000',
        'cut:0',
        'gameplay:10000',
        'results:9000',
      ]);
    });
  });

  it('rejects settings the export job check rejects', () => {
    const bad: [string, ProgramSettings][] = [
      ['unsorted', settings({ segments: [segment(20_000, 30_000), segment(0, 10_000)] })],
      ['overlapping', settings({ segments: [segment(0, 10_000), segment(9000, 20_000)] })],
      ['too short', settings({ segments: [segment(0, 499)] })],
      ['not a number', settings({ segments: [segment(Number.NaN, 1000)] })],
      ['fade too long', settings({ segments: [segment(0, 1000, { fadeMs: 3001 })] })],
      ['crossfade too short', settings({ segments: [segment(0, 1000, { crossfadeMs: 100 })] })],
      ['card too long', settings({ segments: [segment(0, 1000, { cardMs: 6000 })] })],
      [
        'unknown speed',
        settings({
          segments: [{ start: 0, end: 1000, transition: { ...transition(), speed: 4 as 8 } }],
        }),
      ],
    ];
    for (const [name, value] of bad) {
      expect(() => buildProgram(value, PLAY), name).toThrow(RangeError);
    }
    const longIntro = settings();
    longIntro.intro.playerCard.durationMs = 11_000;
    expect(() => buildProgram(longIntro, PLAY)).toThrow(RangeError);
    const shortEffect = settings();
    shortEffect.failure.effectMs = 100;
    expect(() => buildProgram(shortEffect, PLAY)).toThrow(RangeError);
    expect(() => buildProgram(settings(), { ...PLAY, end: 0 })).toThrow(RangeError);
    expect(() => buildProgram(settings(), { ...PLAY, clockRate: 0 })).toThrow(RangeError);
    // Touching segments are fine (a split).
    expect(() =>
      buildProgram(settings({ segments: [segment(0, 1000), segment(1000, 2000)] }), PLAY),
    ).not.toThrow();
  });

  it('lays out many random combinations as the formulas say, joining the clips seamlessly', () => {
    const kinds = ['cut', 'fade', 'crossfade', 'fastForward', 'card'] as const;
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const between = (min: number, max: number): number => min + random() * (max - min);
    const seen = { failEffect: 0, failElsewhere: 0, allAfterFail: 0, cutFastForward: 0 };
    for (let run = 0; run < 400; run++) {
      const segments: Segment[] = [];
      let at = between(-3000, -1000);
      const count = Math.floor(random() * 6);
      for (let i = 0; i < count; i++) {
        // Touching, a short gap (around the shortest to fast-forward through) or a long one.
        const gap = random() < 0.25 ? 0 : random() < 0.4 ? random() * 3000 : random() * 20_000;
        const start = at + gap;
        const end = start + 500 + random() * 20_000;
        segments.push(
          segment(start, end, {
            kind: pick(kinds),
            fadeMs: between(200, 3000),
            crossfadeMs: between(200, 3000),
            cardMs: between(500, 5000),
            speed: pick([8, 16, 32] as const),
          }),
        );
        at = end;
      }
      const rate = pick([0.75, 1, 1.5]);
      const play: PlayExtent = {
        start: -1000,
        end: between(40_000, 100_000),
        failTime: null,
        clockRate: rate,
      };
      // A fail anywhere in the play (inside a segment, in a skipped part, before them all), or at
      // its end as the player gives it.
      const failRoll = random();
      if (failRoll < 0.15) play.failTime = play.end;
      else if (failRoll < 0.6) play.failTime = between(play.start, play.end);
      const own = settings({ segments }, random() < 0.5);
      own.failure = {
        ...own.failure,
        effectMs: between(500, 3000),
        showCard: random() < 0.5,
        cardMs: between(2000, 10_000),
        continueToOutro: random() < 0.5,
      };

      // The kept parts: the segments clamped to the play up to the fail, those left with nothing
      // dropped; the whole play when there are no segments.
      const stop = play.failTime === null ? play.end : Math.min(play.end, play.failTime);
      const parts =
        segments.length === 0
          ? [{ start: play.start, end: stop }]
          : segments
              .map((s) => ({ start: Math.max(play.start, s.start), end: Math.min(stop, s.end) }))
              .filter((part) => part.end > part.start);
      if (parts.length === 0) {
        seen.allAfterFail++;
        expect(() => buildProgram(own, play)).toThrow(RangeError);
        continue;
      }
      const kept = segments.filter((s) => Math.min(stop, s.end) > Math.max(play.start, s.start));

      // The length of the video, from the formulas of each piece.
      let expected = 0;
      if (own.intro.playerCard.enabled) expected += own.intro.playerCard.durationMs;
      if (own.intro.beatmapCard.enabled) expected += own.intro.beatmapCard.durationMs;
      parts.forEach((part, i) => {
        expected += (part.end - part.start) / rate;
        const before = parts[i - 1];
        if (!before) return;
        const t = kept[i - 1]!.transition;
        const gap = (part.start - before.end) / rate;
        const shorter = Math.min(before.end - before.start, part.end - part.start) / rate;
        if (t.kind === 'fade') expected += t.fadeMs;
        else if (t.kind === 'crossfade') expected += Math.min(t.crossfadeMs, shorter);
        else if (t.kind === 'card') expected += t.cardMs;
        else if (t.kind === 'fastForward' && gap >= 1000) expected += Math.max(400, gap / t.speed);
        else if (t.kind === 'fastForward') seen.cutFastForward++;
      });
      const last = parts[parts.length - 1]!;
      const fail = play.failTime;
      const failsInLast = fail !== null && fail > last.start && fail <= last.end;
      if (failsInLast) {
        seen.failEffect++;
        expected += own.failure.effectMs;
        if (own.failure.showCard) expected += own.failure.cardMs;
      } else if (fail !== null && fail < play.end) {
        seen.failElsewhere++;
      }
      if (own.outro.results.enabled && (!failsInLast || own.failure.continueToOutro)) {
        expected += own.outro.results.durationMs;
      }

      const timeline = buildProgram(own, play);
      expectContiguous(timeline);
      expect(timeline.durationMs).toBeCloseTo(expected, 6);
      const played = timeline.clips.filter((clip) => clip.kind === 'gameplay');
      expect(played.map((clip) => [clip.from, clip.to])).toEqual(
        parts.map((part) => [part.start, part.end]),
      );
      const effects = timeline.clips.filter((clip) => clip.kind === 'failEffect');
      expect(effects.length).toBe(failsInLast ? 1 : 0);
      if (failsInLast) expect(effects[0]).toMatchObject({ at: fail });
      expectSeamless(timeline);
    }
    // Every case came up.
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(5);
  });
});

describe('clipIndexAt', () => {
  const timeline = buildProgram(
    settings(
      {
        segments: [
          segment(10_000, 20_000),
          segment(30_000, 40_000, { kind: 'fade', fadeMs: 1000 }),
          segment(50_000, 60_000),
        ],
      },
      true,
    ),
    PLAY,
  );

  it('finds the clip a time falls in', () => {
    // playerCard 0–5 s, beatmapCard 5–10 s, A 10–20 s, cut, B 20–30 s, fade 30–31 s, C 31–41 s,
    // results 41–50 s.
    expect(shape(timeline)).toEqual([
      'playerCard:5000',
      'beatmapCard:5000',
      'gameplay:10000',
      'cut:0',
      'gameplay:10000',
      'fade:1000',
      'gameplay:10000',
      'results:9000',
    ]);
    expect(clipIndexAt(timeline, 0)).toBe(0);
    expect(clipIndexAt(timeline, 4999.9)).toBe(0);
    expect(clipIndexAt(timeline, 5000)).toBe(1);
    expect(clipIndexAt(timeline, 10_000)).toBe(2);
    expect(clipIndexAt(timeline, 19_999)).toBe(2);
    // The cut has no length: its time is the next segment's.
    expect(clipIndexAt(timeline, 20_000)).toBe(4);
    expect(clipIndexAt(timeline, 30_000)).toBe(5);
    expect(clipIndexAt(timeline, 30_999)).toBe(5);
    expect(clipIndexAt(timeline, 31_000)).toBe(6);
    expect(clipIndexAt(timeline, 49_000)).toBe(7);
  });

  it('gives the first clip before the start and the last at and after the end', () => {
    expect(clipIndexAt(timeline, -100)).toBe(0);
    expect(clipIndexAt(timeline, Number.NaN)).toBe(0);
    expect(clipIndexAt(timeline, 50_000)).toBe(7);
    expect(clipIndexAt(timeline, 1e9)).toBe(7);
  });
});

describe('programFrameAt', () => {
  /** A 10–20 s, the transition, B 50–60 s; at `rate`. */
  function joined(change: Partial<Transition>, rate = 1, hud: 'continue' | 'hide' = 'continue') {
    return buildProgram(
      settings({
        segments: [segment(10_000, 20_000, change), segment(50_000, 60_000)],
        hudContinuity: hud,
      }),
      { ...PLAY, clockRate: rate },
    );
  }

  it('maps gameplay to beatmap time at the clock rate', () => {
    const timeline = joined({}, 1.5);
    expect(programFrameAt(timeline, 0)).toEqual({
      kind: 'gameplay',
      time: 10_000,
      hud: { opacity: 1, carry: null },
    });
    expect(programFrameAt(timeline, 1000)).toMatchObject({ kind: 'gameplay', time: 11_500 });
    // B starts at video 6,666.67 ms.
    const startOfB = 10_000 / 1.5;
    expect(programFrameAt(timeline, startOfB)).toMatchObject({ time: 50_000 });
    // Clamped to the time line.
    expect(programFrameAt(timeline, -500)).toMatchObject({ time: 10_000 });
    expect(programFrameAt(timeline, 1e9)).toMatchObject({ time: 60_000 });
  });

  it('runs the HUD to its new values over 450 ms after a cut', () => {
    const timeline = joined({});
    expect(programFrameAt(timeline, 9999)).toMatchObject({ hud: { carry: null } });
    expect(programFrameAt(timeline, 10_000)).toMatchObject({
      time: 50_000,
      hud: { opacity: 1, carry: { from: 20_000, amount: 0 } },
    });
    const halfway = programFrameAt(timeline, 10_225);
    expect(halfway.kind === 'gameplay' && halfway.hud.carry?.amount).toBeCloseTo(0.5, 9);
    expect(programFrameAt(timeline, 10_450)).toMatchObject({ hud: { opacity: 1, carry: null } });
  });

  it('fades a hidden HUD back in over 300 ms after a transition', () => {
    const timeline = joined({}, 1, 'hide');
    expect(programFrameAt(timeline, 10_000)).toMatchObject({ hud: { opacity: 0, carry: null } });
    expect(programFrameAt(timeline, 10_150)).toMatchObject({ hud: { opacity: 0.5 } });
    expect(programFrameAt(timeline, 10_300)).toMatchObject({ hud: { opacity: 1 } });
    // The first segment's HUD shows from its start.
    expect(programFrameAt(timeline, 0)).toMatchObject({ hud: { opacity: 1 } });
  });

  it('fades through black: out over the first half, in over the second', () => {
    const timeline = joined({ kind: 'fade', fadeMs: 1000 });
    // A 0–10 s, fade 10–11 s, B from 11 s.
    expect(programFrameAt(timeline, 10_000)).toEqual({
      kind: 'fade',
      time: 20_000,
      black: 0,
      hud: { opacity: 1, carry: { from: 20_000, amount: 0 } },
    });
    expect(programFrameAt(timeline, 10_250)).toMatchObject({ time: 20_250, black: 0.5 });
    expect(programFrameAt(timeline, 10_500)).toMatchObject({ time: 49_500, black: 1 });
    expect(programFrameAt(timeline, 10_750)).toMatchObject({
      time: 49_750,
      black: 0.5,
      hud: { carry: { amount: 0.5 } },
    });
    expect(programFrameAt(timeline, 11_000)).toEqual({
      kind: 'gameplay',
      time: 50_000,
      hud: { opacity: 1, carry: null },
    });
  });

  it('hides the HUD over a transition when asked to', () => {
    const timeline = joined({ kind: 'fade', fadeMs: 1000 }, 1, 'hide');
    expect(programFrameAt(timeline, 10_000)).toMatchObject({ hud: { opacity: 1, carry: null } });
    expect(programFrameAt(timeline, 10_150)).toMatchObject({ hud: { opacity: 0.5 } });
    expect(programFrameAt(timeline, 10_400)).toMatchObject({ hud: { opacity: 0 } });
    expect(programFrameAt(timeline, 11_000)).toMatchObject({ hud: { opacity: 0 } });
  });

  it('crossfades from the end of one segment into the start of the next', () => {
    const timeline = joined({ kind: 'crossfade', crossfadeMs: 800 }, 1.5);
    const at = 10_000 / 1.5;
    expect(programFrameAt(timeline, at)).toEqual({
      kind: 'crossfade',
      from: 20_000,
      to: 50_000 - 800 * 1.5,
      mix: 0,
      hud: { opacity: 1, carry: { from: 20_000, amount: 0 } },
    });
    const middle = programFrameAt(timeline, at + 400);
    expect(middle).toMatchObject({ kind: 'crossfade', from: 20_600, to: 49_400 });
    expect(middle.kind === 'crossfade' && middle.mix).toBeCloseTo(0.5, 9);
    expect(programFrameAt(timeline, at + 800)).toMatchObject({ kind: 'gameplay', time: 50_000 });
  });

  it('fast-forwards through the skipped part', () => {
    // 30 s skipped at 16×: 1,875 ms from video 10 s.
    const timeline = joined({ kind: 'fastForward', speed: 16 });
    expect(programFrameAt(timeline, 10_000)).toEqual({
      kind: 'fastForward',
      time: 20_000,
      speed: 16,
      ghostStep: 144,
      progress: 0,
    });
    expect(programFrameAt(timeline, 10_937.5)).toMatchObject({ time: 35_000, progress: 0.5 });
    expect(programFrameAt(timeline, 11_875)).toMatchObject({ kind: 'gameplay', time: 50_000 });
    // Faster ghosts never trail more than 180 ms apart.
    const fast = joined({ kind: 'fastForward', speed: 32 });
    expect(programFrameAt(fast, 10_000)).toMatchObject({ ghostStep: 180 });
  });

  it('shows the time skip card over the first frame of the next segment', () => {
    const timeline = joined({ kind: 'card', cardMs: 2000 });
    expect(programFrameAt(timeline, 11_000)).toEqual({
      kind: 'card',
      time: 50_000,
      skippedFrom: 20_000,
      skippedTo: 50_000,
      progress: 0.5,
    });
  });

  it('times scenes and the failure effect from their starts', () => {
    const own = settings({}, true);
    const timeline = buildProgram(own, { start: 0, end: 20_000, failTime: 20_000, clockRate: 1 });
    expect(programFrameAt(timeline, 7000)).toEqual({
      kind: 'scene',
      scene: 'beatmapCard',
      sceneTime: 2000,
      sceneDuration: 5000,
    });
    expect(programFrameAt(timeline, 30_750)).toEqual({
      kind: 'failEffect',
      style: 'freeze',
      at: 20_000,
      progress: 0.5,
    });
    expect(programFrameAt(timeline, 1e9)).toEqual({
      kind: 'scene',
      scene: 'failCard',
      sceneTime: 4500,
      sceneDuration: 4500,
    });
  });

  it('extends a clip past its ends when the clip is given', () => {
    const timeline = joined({ kind: 'fastForward', speed: 16 });
    // Just before B, read in B: B's mapping, not the fast-forward's.
    expect(programFrameAt(timeline, 11_870, 2)).toMatchObject({ kind: 'gameplay', time: 49_995 });
    // Just after A, read in A.
    expect(programFrameAt(timeline, 10_004, 0)).toMatchObject({ kind: 'gameplay', time: 20_004 });
    // A fast-forward read past its end goes on at its own speed.
    const past = programFrameAt(timeline, 11_875 + 62.5, 1);
    expect(past).toMatchObject({ kind: 'fastForward', time: 51_000, progress: 1 });
    // Not clamped to the time line either.
    expect(programFrameAt(timeline, -10, 0)).toMatchObject({ time: 9990 });
    expect(() => programFrameAt(timeline, 0, 99)).toThrow(RangeError);
  });
});
