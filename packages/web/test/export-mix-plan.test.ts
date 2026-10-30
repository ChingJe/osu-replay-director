import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSITION, HitSoundFlags, defaultSkinIni } from '@ord/core';
import type { HitSoundInfo, ProgramClip, ProgramTimeline, TransitionKind } from '@ord/core';
import { gainAt } from '../src/export/audio/gain-curve.ts';
import type { LoopSpan } from '../src/export/audio/loops.ts';
import { CUT_FADE_MS, planMix } from '../src/export/audio/mix-plan.ts';
import type { MixPlan, MixSources, MusicCue, SoundCue } from '../src/export/audio/mix-plan.ts';
import type { MixMedia } from '../src/export/audio/media-cues.ts';
import { mixSampleLookup } from '../src/export/audio/samples.ts';
import type { MixSoundAction } from '../src/export/audio/samples.ts';
import { createSampleSources } from '../src/audio/hitsounds.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import type { TimedSound } from '../src/playback/sounds.ts';

const INFO: HitSoundInfo = {
  hitSound: 0,
  normalSet: 1,
  additionSet: 1,
  index: 0,
  volume: 50,
  filename: '',
} as HitSoundInfo;

/** A hit sound every 100 ms of beatmap time from 0 to 60 s. */
const SOUNDS: TimedSound[] = Array.from({ length: 600 }, (_, i) => ({
  time: i * 100,
  action: { type: 'hit', info: INFO },
}));

function samplesOf(action: MixSoundAction): { url: string; gain: number }[] {
  switch (action.type) {
    case 'hit':
      return [{ url: 'hit', gain: action.info.volume / 100 }];
    case 'tick':
      return [{ url: 'tick', gain: 1 }];
    case 'slide':
      return [
        { url: 'slide', gain: action.info.volume / 100 },
        { url: 'whistle', gain: action.info.volume / 100 },
      ];
    case 'skin':
      return [{ url: action.name, gain: 1 }];
  }
}

/** Clips laid end to end from 0: `gameplay` as [from, to] at the clock rate, others as given. */
type ClipSpec =
  | { gameplay: [number, number] }
  | { transition: TransitionKind; duration: number }
  | { scene: 'playerCard' | 'beatmapCard' | 'results' | 'failCard'; duration: number }
  | { failEffect: 'classic' | 'freeze'; duration: number };

function timeline(specs: ClipSpec[], clockRate = 1): ProgramTimeline {
  const clips: ProgramClip[] = [];
  let at = 0;
  let segment = 0;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    let clip: ProgramClip;
    if ('gameplay' in spec) {
      const [from, to] = spec.gameplay;
      clip = { kind: 'gameplay', start: at, duration: (to - from) / clockRate, from, to, segment };
      segment++;
    } else if ('transition' in spec) {
      const before = specs[i - 1] as { gameplay: [number, number] };
      const after = specs[i + 1] as { gameplay: [number, number] };
      clip = {
        kind: 'transition',
        transition: spec.transition,
        start: at,
        duration: spec.duration,
        from: before.gameplay[1],
        to: after.gameplay[0],
        settings: { ...DEFAULT_TRANSITION, kind: spec.transition },
      };
    } else if ('scene' in spec) {
      clip = { kind: 'scene', scene: spec.scene, start: at, duration: spec.duration };
    } else {
      const before = specs[i - 1] as { gameplay: [number, number] };
      clip = {
        kind: 'failEffect',
        style: spec.failEffect,
        start: at,
        duration: spec.duration,
        at: before.gameplay[1],
      };
    }
    clips.push(clip);
    at += clip.duration;
  }
  return {
    clips,
    durationMs: at,
    play: { start: 0, end: 60_000, failTime: null, clockRate },
    hudContinuity: 'continue',
  };
}

function sources(line: ProgramTimeline, overrides: Partial<MixSources> = {}): MixSources {
  return {
    timeline: line,
    sounds: SOUNDS,
    loops: [],
    samplesOf,
    speed: { rate: line.play.clockRate, pitch: 1 },
    previewTime: 30_000,
    songLengthMs: 60_000,
    intro: { music: 'preview' },
    outro: { music: 'continue' },
    failSound: 'failsound',
    musicVolume: 80,
    effectsVolume: 60,
    fadeInMs: 1000,
    fadeOutMs: 2000,
    ...overrides,
  };
}

/** The music's gain at video time `at`: the cues that cover it, each at its curve. */
function musicAt(plan: MixPlan, at: number): number[] {
  return plan.music
    .filter((cue) => at >= cue.at && at < cue.at + cue.duration)
    .map((cue) => gainAt(cue.gain, at));
}

/** Beatmap time a music cue plays at video time `at` (steady cues). */
function songTimeAt(cue: MusicCue, at: number): number {
  return cue.from + (at - cue.at) * cue.speed.rate;
}

function hitsIn(plan: MixPlan, from: number, to: number): SoundCue[] {
  return plan.sounds.filter((cue) => cue.sample === 'hit' && cue.at >= from && cue.at < to);
}

describe('planMix of one gameplay clip', () => {
  const plan = planMix(sources(timeline([{ gameplay: [1000, 11_000] }], 1.5)));

  it('plays the song along the clip at the play speed', () => {
    expect(plan.durationMs).toBeCloseTo(10_000 / 1.5, 6);
    expect(plan.music).toHaveLength(1);
    const cue = plan.music[0]!;
    expect(cue).toMatchObject({ at: 0, from: 1000, speed: { rate: 1.5, pitch: 1 } });
    expect(cue.duration).toBeCloseTo(plan.durationMs, 6);
    expect(cue.windDown).toBeUndefined();
  });

  it('maps every hit sound of the clip to video time, with its volume', () => {
    const hits = hitsIn(plan, 0, plan.durationMs);
    expect(hits).toHaveLength(100);
    expect(hits[0]).toMatchObject({ at: 0, sample: 'hit', gain: 0.5 });
    expect(hits[1]!.at).toBeCloseTo(100 / 1.5, 9);
    // Full volume until the end of the video, where their tails fade out with the music.
    for (const hit of hits) {
      expect(gainAt(hit.envelope!, hit.at)).toBe(1);
      expect(gainAt(hit.envelope!, plan.durationMs)).toBe(0);
    }
  });

  it('fades the video in and out, and keeps the volumes apart', () => {
    expect(gainAt(plan.master, 0)).toBe(0);
    expect(gainAt(plan.master, 500)).toBeCloseTo(0.5, 9);
    expect(gainAt(plan.master, 1000)).toBe(1);
    expect(gainAt(plan.master, plan.durationMs - 2000)).toBe(1);
    expect(gainAt(plan.master, plan.durationMs - 1000)).toBeCloseTo(0.5, 9);
    expect(gainAt(plan.master, plan.durationMs)).toBe(0);
    expect(plan.musicGain).toBeCloseTo(0.8, 9);
    expect(plan.effectsGain).toBeCloseTo(0.6, 9);
  });
});

describe('planMix at a cut', () => {
  const plan = planMix(
    sources(
      timeline([
        { gameplay: [0, 5000] },
        { transition: 'cut', duration: 0 },
        { gameplay: [20_000, 25_000] },
      ]),
    ),
  );

  it(`fades the music out and in over ${CUT_FADE_MS} ms`, () => {
    const [first, second] = plan.music;
    expect(gainAt(first!.gain, 5000 - CUT_FADE_MS)).toBe(1);
    expect(gainAt(first!.gain, 5000 - CUT_FADE_MS / 2)).toBeCloseTo(0.5, 9);
    expect(gainAt(first!.gain, 5000)).toBe(0);
    expect(first!.at + first!.duration).toBe(5000);
    expect(second!.at).toBe(5000);
    expect(second!.from).toBe(20_000);
    expect(gainAt(second!.gain, 5000)).toBe(0);
    expect(gainAt(second!.gain, 5000 + CUT_FADE_MS / 2)).toBeCloseTo(0.5, 9);
    expect(gainAt(second!.gain, 5000 + CUT_FADE_MS)).toBe(1);
  });

  it(`ends the hit sounds of the first side at the cut, fading out over ${CUT_FADE_MS} ms`, () => {
    const near = hitsIn(plan, 4900, 5100);
    expect(near.map((hit) => hit.at)).toEqual([4900, 5000]);
    const [before, after] = near;
    expect(gainAt(before!.envelope!, 4900)).toBe(1);
    expect(gainAt(before!.envelope!, 5000 - CUT_FADE_MS)).toBe(1);
    expect(gainAt(before!.envelope!, 5000 - CUT_FADE_MS / 2)).toBeCloseTo(0.5, 9);
    expect(gainAt(before!.envelope!, 5000)).toBe(0);
    expect(gainAt(before!.envelope!, 5100)).toBe(0);
    // The next side starts at full volume (its own tail fades at the end of the video).
    expect(gainAt(after!.envelope!, 5000)).toBe(1);
    expect(gainAt(after!.envelope!, 5100)).toBe(1);
  });
});

describe('planMix through a fade', () => {
  const plan = planMix(
    sources(
      timeline([
        { gameplay: [0, 5000] },
        { transition: 'fade', duration: 600 },
        { gameplay: [20_000, 25_000] },
      ]),
    ),
  );

  it('plays on past the first segment fading out, then into the next fading in', () => {
    const [first, second] = plan.music;
    expect(first!.at + first!.duration).toBeCloseTo(5300, 9);
    expect(musicAt(plan, 5000)).toEqual([1]);
    expect(musicAt(plan, 5150)[0]).toBeCloseTo(0.5, 9);
    expect(musicAt(plan, 5299.999)[0]).toBeCloseTo(0, 4);
    expect(second!.at).toBeCloseTo(5300, 9);
    expect(songTimeAt(second!, 5600)).toBeCloseTo(20_000, 9);
    expect(musicAt(plan, 5450)[0]).toBeCloseTo(0.5, 9);
    expect(musicAt(plan, 5600)).toEqual([1]);
  });

  it('fades the hit sounds with the music', () => {
    // The first segment played on: beatmap 5000, 5100 and 5200.
    const out = hitsIn(plan, 5000, 5300);
    expect(out.map((hit) => hit.at)).toEqual([5000, 5100, 5200]);
    expect(gainAt(out[1]!.envelope!, out[1]!.at)).toBeCloseTo(2 / 3, 9);
    // The lead into the next: beatmap 19 700, 19 800 and 19 900.
    const into = hitsIn(plan, 5300, 5600);
    expect(into.map((hit) => Math.round(hit.at))).toEqual([5300, 5400, 5500]);
    expect(gainAt(into[1]!.envelope!, into[1]!.at)).toBeCloseTo(1 / 3, 9);
    // Nothing of the skipped part between them: 50 + 3 + 3 + 50 hits.
    expect(hitsIn(plan, 0, plan.durationMs)).toHaveLength(106);
  });
});

describe('planMix through a fade at the ends of the play', () => {
  const faded = (play: Partial<ProgramTimeline['play']>) => {
    const line = timeline([
      { gameplay: [0, 5000] },
      { transition: 'fade', duration: 600 },
      { gameplay: [20_000, 25_000] },
    ]);
    return planMix(sources({ ...line, play: { ...line.play, ...play } }));
  };

  it('stops the music where the picture holds at the end of the play', () => {
    // The play ends (fails) 100 ms after the first side: its picture holds from video 5100.
    const plan = faded({ end: 5100 });
    const first = plan.music[0]!;
    expect(first.at + first.duration).toBe(5100);
    // The fade is left as it is up to a 10 ms fade out at the stop.
    expect(gainAt(first.gain, 5050)).toBeCloseTo(5 / 6, 9);
    expect(gainAt(first.gain, 5090)).toBeCloseTo(0.7, 9);
    expect(gainAt(first.gain, 5095)).toBeCloseTo(0.5, 9);
    expect(gainAt(first.gain, 5100)).toBe(0);
    expect(musicAt(plan, 5200)).toEqual([]);
    expect(hitsIn(plan, 5000, 5300).map((hit) => hit.at)).toEqual([5000]);
  });

  it('starts the music where the picture starts moving after the start of the play', () => {
    // The play starts 100 ms before the second side: its picture holds until video 5500.
    const plan = faded({ start: 19_900 });
    const second = plan.music[1]!;
    expect(second.at).toBe(5500);
    expect(second.from).toBe(19_900);
    expect(second.at + second.duration).toBeCloseTo(5600 + 5000, 9);
    // A 10 ms fade in from the start, then the fade as it is.
    expect(gainAt(second.gain, 5500)).toBe(0);
    expect(gainAt(second.gain, 5510)).toBeCloseTo(210 / 300, 9);
    expect(gainAt(second.gain, 5550)).toBeCloseTo(250 / 300, 9);
    expect(hitsIn(plan, 5300, 5600).map((hit) => Math.round(hit.at))).toEqual([5500]);
  });
});

describe('planMix through a crossfade', () => {
  const plan = planMix(
    sources(
      timeline([
        { gameplay: [0, 5000] },
        { transition: 'crossfade', duration: 800 },
        { gameplay: [20_000, 25_000] },
      ]),
    ),
  );

  it('plays both sides at equal power over the transition', () => {
    for (let at = 5000; at <= 5800; at += 50) {
      const gains = musicAt(plan, Math.min(at, 5799.999));
      expect(gains).toHaveLength(2);
      const power = gains[0]! ** 2 + gains[1]! ** 2;
      expect(Math.abs(power - 1)).toBeLessThan(0.01);
    }
    expect(musicAt(plan, 5400)[0]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(musicAt(plan, 5400)[1]).toBeCloseTo(Math.SQRT1_2, 9);
    const second = plan.music[1]!;
    expect(songTimeAt(second, 5000)).toBeCloseTo(19_200, 9);
    expect(songTimeAt(second, 5800)).toBeCloseTo(20_000, 9);
  });

  it('plays the hit sounds of both sides', () => {
    const during = hitsIn(plan, 5000, 5800);
    // Eight from the end of the first segment played on, eight from before the next.
    expect(during).toHaveLength(8 + 8);
    expect(during.every((hit) => hit.envelope !== undefined)).toBe(true);
  });
});

describe('planMix through a fast-forward', () => {
  const plan = planMix(
    sources(
      timeline([
        { gameplay: [0, 5000] },
        { transition: 'fastForward', duration: 937.5 },
        { gameplay: [20_000, 25_000] },
      ]),
    ),
  );

  it('silences the music and the hit sounds and plays a whoosh', () => {
    expect(plan.whooshes).toEqual([{ at: 5000, duration: 937.5 }]);
    for (let at = 5000; at < 5937.5; at += 25) expect(musicAt(plan, at)).toEqual([]);
    expect(plan.sounds.filter((cue) => cue.at >= 5000 && cue.at < 5937.5)).toEqual([]);
    expect(gainAt(plan.music[0]!.gain, 5000 - CUT_FADE_MS)).toBe(1);
    expect(gainAt(plan.music[1]!.gain, 5937.5 + CUT_FADE_MS)).toBe(1);
  });

  it('ends the hit sounds of the first side before the whoosh', () => {
    const last = hitsIn(plan, 4900, 5000);
    expect(last).toHaveLength(1);
    expect(gainAt(last[0]!.envelope!, 5000 - CUT_FADE_MS)).toBe(1);
    expect(gainAt(last[0]!.envelope!, 5000)).toBe(0);
  });

  it('plays no whoosh for a fast-forward turned into a cut', () => {
    const cut = planMix(
      sources(
        timeline([
          { gameplay: [0, 5000] },
          { transition: 'fastForward', duration: 0 },
          { gameplay: [5500, 9000] },
        ]),
      ),
    );
    expect(cut.whooshes).toEqual([]);
  });
});

describe('planMix through a time skip card', () => {
  const plan = planMix(
    sources(
      timeline([
        { gameplay: [0, 5000] },
        { transition: 'card', duration: 1500 },
        { gameplay: [20_000, 25_000] },
      ]),
    ),
  );

  it('is silent, then fades the next segment in over its last 500 ms', () => {
    expect(musicAt(plan, 5000)).toEqual([]);
    expect(musicAt(plan, 5900)).toEqual([]);
    const second = plan.music[1]!;
    expect(second.at).toBe(6000);
    expect(songTimeAt(second, 6500)).toBe(20_000);
    expect(musicAt(plan, 6250)[0]).toBeCloseTo(0.5, 9);
    expect(musicAt(plan, 6500)).toEqual([1]);
    expect(plan.sounds.filter((cue) => cue.at >= 5000 && cue.at < 6500)).toEqual([]);
  });
});

describe('planMix of the intro and the outro', () => {
  const specs: ClipSpec[] = [
    { scene: 'playerCard', duration: 3000 },
    { scene: 'beatmapCard', duration: 3000 },
    { gameplay: [0, 10_000] },
    { scene: 'results', duration: 5000 },
  ];

  it('plays the song from its preview point over the intro, fading in and out', () => {
    const plan = planMix(sources(timeline(specs)));
    const intro = plan.music[0]!;
    expect(intro).toMatchObject({
      at: 0,
      duration: 6000,
      from: 30_000,
      speed: { rate: 1, pitch: 1 },
    });
    expect(gainAt(intro.gain, 0)).toBe(0);
    expect(gainAt(intro.gain, 1000)).toBe(1);
    expect(gainAt(intro.gain, 5000)).toBe(1);
    expect(gainAt(intro.gain, 5500)).toBeCloseTo(0.5, 9);
    expect(gainAt(intro.gain, 6000)).toBe(0);
    // The video does not fade in: the intro's music does.
    expect(gainAt(plan.master, 0)).toBe(1);
  });

  it('takes 40 % of the song without a preview point, and nothing with `none`', () => {
    expect(planMix(sources(timeline(specs), { previewTime: -1 })).music[0]!.from).toBe(24_000);
    const silent = planMix(sources(timeline(specs), { intro: { music: 'none' } }));
    expect(silent.music).toHaveLength(1);
    expect(silent.music[0]!.at).toBe(6000);
  });

  it('plays the song on through the outro and fades the video out', () => {
    const plan = planMix(sources(timeline(specs)));
    const play = plan.music[1]!;
    expect(play.at + play.duration).toBe(21_000);
    expect(musicAt(plan, 20_000)).toEqual([1]);
    expect(songTimeAt(play, 20_000)).toBe(14_000);
    expect(gainAt(plan.master, 20_000)).toBeCloseTo(0.5, 9);
    // No hit sounds after the play; those of its end ring on with the music.
    expect(plan.sounds.every((cue) => cue.at < 16_000)).toBe(true);
    expect(hitsIn(plan, 15_900, 16_000)[0]!.envelope).toBeUndefined();
  });

  it('ends the music with the play when the outro is silent', () => {
    const plan = planMix(sources(timeline(specs), { outro: { music: 'none' } }));
    expect(musicAt(plan, 16_500)).toEqual([]);
    expect(gainAt(plan.music[1]!.gain, 16_000)).toBe(0);
  });
});

describe('planMix of a failure', () => {
  const failed = (style: 'classic' | 'freeze', failSound: string | null = 'failsound') =>
    planMix(
      sources(
        timeline([
          { gameplay: [0, 8000] },
          { failEffect: style, duration: 1500 },
          { scene: 'failCard', duration: 4000 },
        ]),
        {
          failSound,
          // The engine's failure sound is in the play's sounds too.
          sounds: [...SOUNDS, { time: 8000, action: { type: 'skin', name: 'failsound' } }],
        },
      ),
    );

  it('winds the music down over a classic effect and plays the failure sound once', () => {
    const plan = failed('classic');
    const windDown = plan.music.find((cue) => cue.windDown)!;
    expect(windDown).toMatchObject({ at: 8000, duration: 1500, from: 8000 });
    expect(gainAt(windDown.gain, 8000 + CUT_FADE_MS)).toBe(1);
    // The play's cue hands over with a short crossfade.
    expect(plan.music[0]!.at + plan.music[0]!.duration).toBe(8000 + CUT_FADE_MS);
    const fails = plan.sounds.filter((cue) => cue.sample === 'failsound');
    expect(fails).toEqual([{ at: 8000, sample: 'failsound', gain: 1 }]);
    expect(hitsIn(plan, 8000, 20_000)).toEqual([]);
    // The music plays on into the effect: so do the sounds of the play's end.
    expect(hitsIn(plan, 7900, 8000)[0]!.envelope).toBeUndefined();
  });

  it('fades the music out over 500 ms on a freeze effect', () => {
    const plan = failed('freeze');
    expect(plan.music.some((cue) => cue.windDown)).toBe(false);
    expect(musicAt(plan, 8250)[0]).toBeCloseTo(0.5, 9);
    expect(musicAt(plan, 8600)).toEqual([]);
    expect(plan.sounds.filter((cue) => cue.sample === 'failsound')).toHaveLength(1);
  });

  it('plays no failure sound when the skin has none', () => {
    expect(failed('freeze', null).sounds.some((cue) => cue.sample === 'failsound')).toBe(false);
  });
});

describe('planMix of the loops', () => {
  const loops: LoopSpan[] = [
    { kind: 'slide', start: 1000, end: 2500, info: INFO },
    {
      kind: 'spin',
      start: 3000,
      end: 6000,
      rates: [
        { time: 3000, rate: 0.5 },
        { time: 4000, rate: 1 },
        { time: 5990, rate: 1.5 },
      ],
    },
  ];

  it('loops the slide samples and the spin with its rising rate, in video time', () => {
    const plan = planMix(sources(timeline([{ gameplay: [0, 5000] }], 2), { loops, sounds: [] }));
    const slides = plan.sounds.filter((cue) => cue.sample === 'slide' || cue.sample === 'whistle');
    const envelope = [
      { at: 2500 - CUT_FADE_MS, gain: 1 },
      { at: 2500, gain: 0 },
    ];
    expect(slides).toEqual([
      { at: 500, sample: 'slide', gain: 0.5, loopUntil: 1250, envelope },
      { at: 500, sample: 'whistle', gain: 0.5, loopUntil: 1250, envelope },
    ]);
    const spin = plan.sounds.find((cue) => cue.sample === 'spinnerspin')!;
    expect(spin.at).toBe(1500);
    // Cut off where the clip ends, with the music's fade.
    expect(spin.loopUntil).toBe(2500);
    expect(spin.envelope).toEqual(envelope);
    expect(spin.rate).toEqual([
      { at: 1500, gain: 0.5 },
      { at: 2000, gain: 1 },
    ]);
  });

  it('gives a steady spin a constant rate', () => {
    const steady: LoopSpan[] = [
      {
        kind: 'spin',
        start: 3000,
        end: 4000,
        rates: [
          { time: 3000, rate: 1 },
          { time: 3500, rate: 1 },
        ],
      },
    ];
    const plan = planMix(sources(timeline([{ gameplay: [0, 5000] }]), { loops: steady }));
    expect(plan.sounds.find((cue) => cue.sample === 'spinnerspin')!.rate).toBe(1);
  });
});

describe('mixSampleLookup', () => {
  const ini = defaultSkinIni();
  ini.general.layeredHitSounds = false;
  const files: Record<string, string> = {};
  for (const name of [
    'normal-hitnormal.wav',
    'normal-hitwhistle.wav',
    'normal-sliderslide.wav',
    'normal-sliderwhistle.wav',
    'normal-slidertick.wav',
    'spinnerspin.wav',
  ]) {
    files[name] = name;
  }
  const skin = createSkinResolver({ id: 'imported:skin', files, ini }, null);
  const lookup = mixSampleLookup(createSampleSources(null, skin));
  const info = { ...INFO, hitSound: HitSoundFlags.Whistle, volume: 70 };

  it("finds the player's samples and volumes for every kind of sound, the slide loop too", () => {
    const urls = (action: MixSoundAction) => lookup(action).map((sample) => sample.url);
    expect(urls({ type: 'hit', info })).toEqual([skin.sample('normal-hitwhistle')]);
    expect(urls({ type: 'slide', info })).toEqual([skin.sample('normal-sliderwhistle')]);
    expect(urls({ type: 'slide', info: INFO })).toEqual([skin.sample('normal-sliderslide')]);
    expect(urls({ type: 'tick', info })).toEqual([skin.sample('normal-slidertick')]);
    expect(lookup({ type: 'skin', name: 'spinnerspin' })).toEqual([
      { url: skin.sample('spinnerspin'), gain: 1 },
    ]);
    expect(lookup({ type: 'skin', name: 'combobreak' })).toEqual([]);
    expect(lookup({ type: 'hit', info }).every((sample) => sample.gain === 0.7)).toBe(true);
  });
});

describe('planMix without fades', () => {
  it('leaves the video at full gain when both fades are 0', () => {
    const plan = planMix(
      sources(timeline([{ gameplay: [0, 5000] }]), { fadeInMs: 0, fadeOutMs: 0 }),
    );
    for (const at of [0, 2500, 5000]) expect(gainAt(plan.master, at)).toBe(1);
  });
});

describe('planMix of video elements mixed in', () => {
  const media = (overrides: Partial<MixMedia> = {}): MixMedia => ({
    sample: 'video',
    gain: 0.8,
    loop: true,
    durationMs: 3000,
    windows: () => null,
    sceneWindows: () => [],
    sceneStart: () => 0,
    ...overrides,
  });
  const plan = (specs: ClipSpec[], one: MixMedia = media(), rate = 1) =>
    planMix(sources(timeline(specs, rate), { media: [one] })).media;

  it('plays from the start of the gameplay, at its volume, fading in and out', () => {
    expect(planMix(sources(timeline([{ gameplay: [0, 5000] }]))).media).toEqual([]);
    const cues = plan([
      { scene: 'playerCard', duration: 2000 },
      { gameplay: [1000, 9000] },
      { scene: 'results', duration: 3000 },
    ]);
    expect(cues).toHaveLength(1);
    const cue = cues[0]!;
    expect(cue).toMatchObject({
      at: 2000,
      duration: 8000,
      sample: 'video',
      from: 0,
      period: 3000,
      gain: 0.8,
    });
    expect(gainAt(cue.envelope, 2000)).toBe(0);
    expect(gainAt(cue.envelope, 2000 + CUT_FADE_MS)).toBe(1);
    expect(gainAt(cue.envelope, 9000)).toBe(1);
    expect(gainAt(cue.envelope, 10_000)).toBe(0);
  });

  it('plays on across cuts and crossfades, and dips through a fade', () => {
    const across = plan([
      { gameplay: [0, 4000] },
      { transition: 'crossfade', duration: 600 },
      { gameplay: [10_000, 12_000] },
      { transition: 'fade', duration: 1000 },
      { gameplay: [20_000, 22_000] },
    ]);
    expect(across).toHaveLength(1);
    const cue = across[0]!;
    expect(cue).toMatchObject({ at: 0, from: 0, duration: 4000 + 600 + 2000 + 1000 + 2000 });
    expect(gainAt(cue.envelope, 4300)).toBe(1);
    // The fade: out over its first half and in over its second.
    expect(gainAt(cue.envelope, 6600)).toBe(1);
    expect(gainAt(cue.envelope, 7100)).toBe(0);
    expect(gainAt(cue.envelope, 7600)).toBe(1);
  });

  it('is silent through a fast-forward and a time skip card, its time running on', () => {
    for (const transition of ['fastForward', 'card'] as const) {
      const cues = plan([
        { gameplay: [0, 4000] },
        { transition, duration: 1500 },
        { gameplay: [10_000, 12_000] },
      ]);
      expect(cues.map((cue) => [cue.at, cue.duration, cue.from])).toEqual([
        [0, 4000, 0],
        [5500, 2000, 5500],
      ]);
      expect(gainAt(cues[0]!.envelope, 4000)).toBe(0);
      expect(gainAt(cues[1]!.envelope, 5500)).toBe(0);
    }
  });

  it('stops at the end of a video that does not loop', () => {
    const cues = plan([{ gameplay: [0, 8000] }], media({ loop: false }));
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({ at: 0, duration: 3000, from: 0 });
    expect(cues[0]!.period).toBeUndefined();
    expect(gainAt(cues[0]!.envelope, 3000)).toBe(0);
  });

  it('starts again with each scene it shows in, as its picture does', () => {
    // In the gameplay and the results: one stretch in the gameplay, then from its start again.
    const cues = plan(
      [
        { scene: 'playerCard', duration: 2000 },
        { gameplay: [1000, 9000] },
        { scene: 'results', duration: 3000 },
      ],
      media({ sceneWindows: (scene) => (scene === 'results' ? null : []) }),
    );
    expect(cues.map((cue) => [cue.at, cue.duration, cue.from])).toEqual([
      [2000, 8000, 0],
      [10_000, 3000, 0],
    ]);
    // Each fades at the cut, so that neither clicks.
    expect(gainAt(cues[0]!.envelope, 10_000)).toBe(0);
    expect(gainAt(cues[1]!.envelope, 10_000)).toBe(0);
    expect(gainAt(cues[1]!.envelope, 10_000 + CUT_FADE_MS)).toBe(1);
    // In two scenes one after the other: each from its own start.
    const intro = plan(
      [
        { scene: 'playerCard', duration: 2000 },
        { scene: 'beatmapCard', duration: 2500 },
        { gameplay: [1000, 9000] },
      ],
      media({ windows: () => [], sceneWindows: () => null, loop: false }),
    );
    expect(intro.map((cue) => [cue.at, cue.duration, cue.from])).toEqual([
      [0, 2000, 0],
      [2000, 2500, 0],
    ]);
  });

  it('is silent through the failure effect and plays in the failure card from its clip time', () => {
    const cues = plan(
      [
        { gameplay: [0, 4000] },
        { failEffect: 'freeze', duration: 1500 },
        { scene: 'failCard', duration: 2000 },
      ],
      media({
        windows: () => [],
        sceneWindows: (scene) => (scene === 'failCard' ? null : []),
        // The failure card's clip starts with the effect.
        sceneStart: (scene) => (scene === 'failCard' ? 1500 : 0),
      }),
    );
    expect(cues.map((cue) => [cue.at, cue.duration, cue.from])).toEqual([[5500, 2000, 1500]]);
  });

  it('plays only within its spans in a scene, and stops at the end of a video that does not loop', () => {
    const spanned = plan(
      [{ gameplay: [0, 4000] }, { scene: 'results', duration: 5000 }],
      media({ windows: () => [], sceneWindows: () => [[500, 1500]] }),
    );
    expect(spanned.map((cue) => [cue.at, cue.duration, cue.from])).toEqual([[4500, 1000, 500]]);
    const once = plan(
      [{ gameplay: [0, 4000] }, { scene: 'results', duration: 5000 }],
      media({ windows: () => [], sceneWindows: () => null, loop: false }),
    );
    expect(once.map((cue) => [cue.at, cue.duration, cue.from])).toEqual([[4000, 3000, 0]]);
  });

  it('plays only where an element with spans shows, at the play speed', () => {
    const spanned = media({
      windows: (segment) => (segment === 0 ? [[2000, 5000]] : []),
    });
    const cues = plan(
      [
        { scene: 'beatmapCard', duration: 1000 },
        { gameplay: [1000, 7000] },
        { transition: 'crossfade', duration: 500 },
        { gameplay: [9000, 12_000] },
      ],
      spanned,
      1.5,
    );
    // Beatmap 2000–5000 at 1.5×, from a clip starting at video 1000 (beatmap 1000).
    expect(cues).toHaveLength(1);
    expect(cues[0]!.at).toBeCloseTo(1000 + 1000 / 1.5, 6);
    expect(cues[0]!.duration).toBeCloseTo(3000 / 1.5, 6);
    expect(cues[0]!.from).toBeCloseTo(1000 / 1.5, 6);
  });
});
