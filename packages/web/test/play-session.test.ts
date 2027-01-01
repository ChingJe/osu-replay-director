import { describe, expect, it } from 'vitest';
import { STANDARDISED_SCORE_TRACK } from '../../core/src/style-packs/sided-names.ts';
import {
  autoKeyFrames,
  createGame,
  createRules,
  framesFromInputs,
  framesWithUpdates,
  generateAutoInputs,
  recordPlay,
} from '@ord/core';
import type {
  AppliedMod,
  GameFrame,
  GameInput,
  HitSoundInfo,
  HitWindows,
  KeyFrame,
  OsuScore,
  ProcessedBeatmap,
  RuleSet,
  Value,
  WidgetSources,
} from '@ord/core';
import {
  NO_HIT_SOUNDS,
  PlaybackSession,
  SOUND_LOOKAHEAD_MS,
  STALE_SOUND_MS,
} from '../src/playback/session.ts';
import type { SessionHitSounds, SessionMusic, SessionOptions } from '../src/playback/session.ts';
import { PreviewResult } from '../src/studio/preview/preview-result.ts';
import { playStartTime } from '../src/playback/start-time.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import { WidgetFeed } from '../src/playback/widget-sources.ts';
import type { HudState, RenderFrame } from '../src/render/types.ts';
import { CIRCLE, SLIDER, SPINNER, makeMap } from './play-helpers.ts';

/**
 * Maximum combo of [CIRCLE, SLIDER, SPINNER], counted by hand: the circle,
 * the slider's head, three ticks, two repeats and tail, and the spinner.
 */
const MAX_COMBO = 1 + (1 + 3 + 2 + 1) + 1;

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };

/**
 * A music clock the test moves by hand. Its context time is `CONTEXT_ORIGIN`
 * seconds plus the real time since the clock was last anchored (start,
 * resume, seek or rate change), like the real player's.
 */
class FakeMusic implements SessionMusic {
  time = 0;
  /** The mix's gain the session last gave the song. */
  mix = 1;
  setMix(gain: number): void {
    this.mix = gain;
  }
  /** The (rate, pitch) of each crossfaded step, where the music can crossfade. */
  readonly crossfaded: [number, number][] = [];
  crossfadeRate(rate: number, pitch: number): boolean {
    this.crossfaded.push([rate, pitch]);
    this.rate = rate;
    this.pitch = pitch;
    return true;
  }
  /** The rates the session glided to; none where it restarts with `setRate`. */
  readonly glided: number[] = [];
  glide = false;
  glideRate(rate: number): boolean {
    if (!this.glide) return false;
    this.glided.push(rate);
    this.rate = rate;
    return true;
  }
  isPlaying = false;
  rate = 1;
  /** The music's pitch factor, as the last `setRate` gave it. */
  pitch = 1;
  /** Beatmap time and context time of the last anchor. */
  private anchorTime = 0;
  private anchorContext = CONTEXT_ORIGIN;
  currentTime(): number {
    return this.time;
  }
  /** Context time now, from the beatmap time the test has moved the clock to. */
  get contextNow(): number {
    return this.anchorContext + (this.time - this.anchorTime) / 1000 / this.rate;
  }
  contextTimeAt(time: number): number | null {
    if (!this.isPlaying) return null;
    return this.anchorContext + (time - this.anchorTime) / 1000 / this.rate;
  }
  private reanchor(): void {
    this.anchorContext = this.contextNow;
    this.anchorTime = this.time;
  }
  pause(): void {
    this.reanchor();
    this.isPlaying = false;
  }
  resume(): void {
    this.reanchor();
    this.isPlaying = true;
  }
  seek(time: number): void {
    this.reanchor();
    this.time = time;
    this.anchorTime = time;
  }
  setRate(rate: number, pitch = rate): void {
    this.reanchor();
    this.rate = rate;
    this.pitch = pitch;
  }
}

/** Context time at which the fake clock was first anchored, in seconds. */
const CONTEXT_ORIGIN = 100;

interface PlayedSound {
  readonly name: string;
  /** Context time it was scheduled for; undefined for "now". */
  readonly when: number | undefined;
  cancelled: boolean;
}

class FakeHitSounds implements SessionHitSounds {
  readonly played: PlayedSound[] = [];
  sliding = false;
  loops = 0;
  /** Rates set on the spin loop, in order. */
  readonly spinRates: number[] = [];
  /** Names of the sounds that were not cancelled, in the order they were scheduled. */
  get calls(): string[] {
    return this.played.filter((sound) => !sound.cancelled).map((sound) => sound.name);
  }
  private record(name: string, when: number | undefined) {
    const sound: PlayedSound = { name, when, cancelled: false };
    this.played.push(sound);
    return {
      setRate() {},
      setVolume() {},
      stop: () => {
        sound.cancelled = true;
      },
    };
  }
  /** The levels the sounds were asked to play at, in order (hit sounds and ticks, skin sounds). */
  readonly levels: (number | undefined)[] = [];
  playHitSound(info: HitSoundInfo, when?: number, level?: number) {
    this.levels.push(level);
    return this.record(`hit ${info.hitSound}`, when);
  }
  playSliderTick(_info: HitSoundInfo, when?: number, level?: number) {
    this.levels.push(level);
    return this.record('tick', when);
  }
  playSkinSound(name: string, when?: number, level?: number) {
    this.levels.push(level);
    return this.record(name, when);
  }
  /** The levels the slide sound was asked for, one per frame of tracking. */
  readonly slideLevels: (number | undefined)[] = [];
  /** The volumes set on the spin loop, in order. */
  readonly spinVolumes: number[] = [];
  startSliderSlide(_info?: HitSoundInfo, level?: number): void {
    this.sliding = true;
    this.slideLevels.push(level);
  }
  stopSliderSlide(): void {
    this.sliding = false;
  }
  loopSkinSound() {
    this.loops++;
    return {
      setRate: (rate: number) => void this.spinRates.push(rate),
      setVolume: (volume: number) => void this.spinVolumes.push(volume),
      stop: () => void this.loops--,
    };
  }
}

class FakeRenderer {
  frames = 0;
  resets = 0;
  last: RenderFrame | null = null;
  render(frame: RenderFrame): void {
    this.frames++;
    this.last = frame;
  }
  reset(): void {
    this.resets++;
  }
}

interface SetupOptions {
  /** Default: a circle, a slider and a spinner. */
  readonly beatmap?: ProcessedBeatmap;
  /** Default: Auto's inputs. */
  readonly inputs?: readonly GameInput[];
  /** The frames played instead of `inputs`'. */
  readonly frames?: GameFrame[];
  /** The keys the overlay shows; the frames' own when left out. */
  readonly keyFrames?: readonly KeyFrame[];
  readonly mods?: readonly AppliedMod[];
  /** Default: stable's rules for `mods`. */
  readonly rules?: RuleSet;
  readonly spinnerFrequencyModulate?: boolean;
  /** Which hit sounds each moment is heard with (a project whose game sound clips chose other skins). */
  readonly hitSoundsAt?: SessionOptions['hitSoundsAt'];
  readonly musicLevelAt?: SessionOptions['musicLevelAt'];
  readonly songSpeedAt?: SessionOptions['songSpeedAt'];
  readonly widgets?: Pick<WidgetFeed, 'sources'>;
  /** The preview's audio offset, real ms. */
  readonly audioOffsetMs?: number;
}

function setup(options: SetupOptions = {}) {
  const {
    beatmap = makeMap([CIRCLE, SLIDER, SPINNER]),
    mods = [],
    spinnerFrequencyModulate,
  } = options;
  const music = new FakeMusic();
  const hitSounds = new FakeHitSounds();
  const renderer = new FakeRenderer();
  let completed = 0;
  const introStart = playStartTime(beatmap, 0);
  const frames = options.frames ?? framesFromInputs(options.inputs ?? generateAutoInputs(beatmap));
  const { rules } = options;
  const session = new PlaybackSession({
    beatmap,
    frames,
    keyFrames: options.keyFrames ?? autoKeyFrames(frames),
    createGame: () => createGame(beatmap, rules ? { rules } : { mods }),
    introStart,
    renderer,
    music,
    hitSounds,
    ...(spinnerFrequencyModulate === undefined ? {} : { spinnerFrequencyModulate }),
    ...(options.hitSoundsAt === undefined ? {} : { hitSoundsAt: options.hitSoundsAt }),
    ...(options.musicLevelAt === undefined ? {} : { musicLevelAt: options.musicLevelAt }),
    ...(options.songSpeedAt === undefined ? {} : { songSpeedAt: options.songSpeedAt }),
    ...(options.widgets ? { widgets: options.widgets } : {}),
    ...(options.audioOffsetMs === undefined
      ? {}
      : { audioOffsetMs: () => options.audioOffsetMs ?? 0 }),
    onComplete: () => void completed++,
  });
  /** Runs frames every `step` ms of beatmap time up to `until`. */
  const run = (until: number, step = 16): void => {
    while (music.time < until) {
      music.time = Math.min(until, music.time + step);
      session.update();
    }
  };
  return {
    beatmap,
    frames,
    music,
    hitSounds,
    renderer,
    session,
    run,
    introStart,
    completed: () => completed,
  };
}

describe('an Auto session played to the end', () => {
  it('judges every object a 300 and reaches the maximum combo', () => {
    const { session, run, music, completed } = setup();
    session.start(-1000);
    expect(music.isPlaying).toBe(true);
    run(13000);
    expect(session.status).toBe('completed');
    expect(session.game.counts).toEqual({ count300: 3, count100: 0, count50: 0, countMiss: 0 });
    expect(session.game.maxCombo).toBe(MAX_COMBO);
    expect(session.game.combo).toBe(MAX_COMBO);
    expect(completed()).toBe(1);
    // The music runs on after the last judgement; pausing stops it.
    expect(session.playing).toBe(true);
    expect(session.pause()).toBe(true);
    expect(music.isPlaying).toBe(false);
  });

  it('sounds every hit, tick and edge once when played frame by frame', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(13000);
    const hits = hitSounds.calls.filter((call) => call.startsWith('hit')).length;
    const ticks = hitSounds.calls.filter((call) => call === 'tick').length;
    // The circle, the slider's head, two repeats and tail, and the spinner.
    expect(hits).toBe(1 + 4 + 1);
    expect(ticks).toBe(3);
  });

  it('draws the HUD and the cursor from the engine', () => {
    const { session, run, renderer } = setup();
    session.start(-1000);
    run(1500);
    const frame = renderer.last!;
    expect(frame.time).toBe(1500);
    expect(frame.hud.combo).toBe(session.game.combo);
    expect(frame.hud.score).toBe(session.game.score);
    expect(frame.cursor).toEqual({
      x: session.game.cursor.x,
      y: session.game.cursor.y,
      pressed: session.game.held,
    });
    expect(frame.objects[0]!.result).toBe(300);
  });

  it('leaves out the sounds of events that are too far behind the clock', () => {
    const { session, music, hitSounds } = setup();
    session.start(-1000);
    // One frame long after the circle: it is judged, but not heard.
    music.time = 1000 + STALE_SOUND_MS + 50;
    session.update();
    expect(session.game.counts.count300).toBe(1);
    expect(hitSounds.calls).toEqual([]);
  });
});

describe('moving an Auto session in time', () => {
  it('plays everything before the target at once, silently, and holds there', () => {
    const { session, music, hitSounds, renderer } = setup();
    session.prepare(5000);
    expect(music.isPlaying).toBe(false);
    expect(music.time).toBe(5000);
    expect(session.status).toBe('idle');
    expect(renderer.resets).toBe(1);
    expect(session.game.counts.count300).toBe(2);
    expect(session.game.combo).toBe(1 + 7);
    expect(hitSounds.calls).toEqual([]);
    session.update();
    expect(renderer.last!.objects[1]!.result).toBe(300);
    expect(renderer.last!.objects[2]!.result).toBeNull();
  });

  it('forgets what happened after the target when moved back', () => {
    const { session, run, renderer } = setup();
    session.start(-1000);
    run(9000);
    session.moveTo(1500);
    expect(session.status).toBe('running');
    session.update();
    expect(renderer.last!.objects.map((object) => object.result)).toEqual([300, null, null]);
  });

  it('keeps a paused session paused when moved', () => {
    const { session, run, music } = setup();
    session.start(-1000);
    run(500);
    session.pause();
    session.moveTo(3000);
    expect(music.isPlaying).toBe(false);
    session.resume();
    expect(session.status).toBe('idle');
    session.begin();
    expect(music.isPlaying).toBe(true);
  });

  it('is complete as soon as it begins past the end', () => {
    const { session, completed } = setup();
    session.prepare(14000);
    expect(session.status).toBe('idle');
    session.begin();
    expect(session.status).toBe('completed');
    expect(completed()).toBe(1);
  });

  it('shows the same intro countdown wherever it was moved to', () => {
    const map = makeMap(['100,100,9000,1,0,0:0:0:0:']);
    const straight = setup({ beatmap: map });
    straight.session.start(straight.introStart);
    straight.run(4000);
    const moved = setup({ beatmap: map });
    moved.session.moveTo(4000);
    moved.session.update();
    expect(straight.renderer.last!.hud.countdown).not.toBeNull();
    expect(moved.renderer.last!.hud.countdown).toEqual(straight.renderer.last!.hud.countdown);
  });
});

describe('a session of other fixed inputs', () => {
  /** Only the circle is clicked, on time; the slider and the spinner are missed (NF: no fail). */
  const inputs: GameInput[] = [
    { type: 'move', time: 900, x: 100, y: 100 },
    { type: 'press', time: 1000, source: 'k1' },
    { type: 'release', time: 1050, source: 'k1' },
  ];
  const mods = [{ acronym: 'NF' }];
  const hits = (calls: string[]) => calls.filter((call) => call.startsWith('hit')).length;

  it('plays and sounds exactly those inputs', () => {
    const { session, run, hitSounds } = setup({ inputs, mods });
    session.start(-1000);
    run(13000);
    expect(session.game.counts).toEqual({ count300: 1, count100: 0, count50: 0, countMiss: 2 });
    expect(hits(hitSounds.calls)).toBe(1);
    expect(hitSounds.calls).not.toContain('tick');
  });

  it('replays them silently up to the target when moved', () => {
    const { session, run, hitSounds, renderer } = setup({ inputs, mods });
    session.start(-1000);
    run(500);
    session.moveTo(3000);
    session.update();
    expect(renderer.last!.objects[0]!.result).toBe(300);
    expect(hitSounds.calls).toEqual([]);
    session.moveTo(0);
    run(1200);
    expect(hits(hitSounds.calls)).toBe(1);
  });
});

describe('the HUD widgets of a session', () => {
  /** The circle hit 20 ms late, the slider's head 30 ms early, the spinner missed. */
  const inputs: GameInput[] = [
    { type: 'move', time: 900, x: 100, y: 100 },
    { type: 'press', time: 1020, source: 'auto1' },
    { type: 'release', time: 1060, source: 'auto1' },
    { type: 'move', time: 1900, x: 100, y: 200 },
    { type: 'press', time: 1970, source: 'auto2' },
    { type: 'release', time: 2100, source: 'auto2' },
  ];
  const mods = [{ acronym: 'NF' }];
  const widgets = (frame: RenderFrame) => ({
    keys: frame.hud.keys,
    hitError: frame.hud.hitError,
    judgements: frame.hud.judgements,
  });

  it('shows the keys, the hits and the counts of the play', () => {
    const { session, run, renderer } = setup({ inputs, mods });
    session.start(-1000);
    run(1030);
    expect(widgets(renderer.last!)).toEqual({
      keys: expect.objectContaining({
        labels: ['K1', 'K2'],
        down: [true, false],
        counts: [1, 0],
        pressed: [true, false],
      }),
      hitError: {
        unstableRate: 0,
        marks: [{ offset: 20, result: 300, fade: 10 / 10_000 }],
        // The arrow has had 10 of its 800 ms towards the average, 4 (a fifth of the error).
        average: expect.closeTo(4 * (0.0125 * 1.9875), 6),
        bins: expect.any(Array),
      },
      judgements: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
    });
    // The one hit is in the bin the late 20 ms is in, 10 ms into its 350 ms of being lit.
    const bins = renderer.last!.hud.hitError.bins!;
    expect(bins.flatMap((bin, index) => (bin.count > 0 ? [index] : []))).toEqual([12]);
    expect(bins[12]).toMatchObject({ count: 1, height: 0.25, result: 300 });
    expect(bins[12]!.lit).toBeCloseTo(1 - 10 / 350, 6);
    run(13000);
    const end = renderer.last!.hud;
    expect(end.judgements).toEqual(session.game.counts);
    // Errors 20 and -30: mean -5, deviation 25.
    expect(end.hitError.unstableRate).toBeCloseTo(250, 10);
    expect(end.keys).toMatchObject({ labels: ['K1', 'K2'], down: [false, false], counts: [1, 1] });
  });

  it('gives a style pack the four keys of a play that used them all, each with its press', () => {
    const none = { k1: false, k2: false, m1: false, m2: false };
    const keyFrames = (['k1', 'k2', 'm1', 'm2'] as const).flatMap((button, at) => [
      { ...none, time: 1000 + 100 * at, [button]: true },
      { ...none, time: 1050 + 100 * at },
    ]);
    const { session, run, renderer } = setup({ inputs, mods, keyFrames });
    session.start(-1000);
    run(1600);
    const values = new Map<string, Value>();
    const names = ['keys.used', 'keys.usedPresses'];
    readPackValues(values, names, renderer.last!.hud, WINDOWS, 1600, null);
    expect(values.get('keys.used')).toMatchObject(
      ['K1', 'K2', 'M1', 'M2'].map((label, at) => ({ key: at + 1, label })),
    );
    expect(values.get('keys.usedPresses')).toMatchObject(
      [1, 2, 3, 4].map((lane, at) => ({ lane, beatmapStart: 1000 + 100 * at })),
    );
  });

  it('gives a comparison the score out of a million of the whole play, and its glide', () => {
    const { session, run, renderer } = setup();
    session.start(-1000);
    run(13000);
    const { standardisedScores, packPlay } = renderer.last!.hud;
    const total = standardisedScores!().at(-1)!.value;
    // Every object hit: 985,000 for Classic's 0.985, more by what the spinner gives.
    expect(total).toBeGreaterThan(985_000);
    expect(packPlay!.get().valueAt(STANDARDISED_SCORE_TRACK, 13000)).toBe(total);
    const result = new PreviewResult().of(session, 13000);
    expect(result.standardisedScores!().at(-1)!.value).toBe(total);
  });

  it('counts that score with the mods of the play, as its client judges', () => {
    const rules = createRules({ client: 'lazer', mods: [{ acronym: 'HD' }] });
    const { session, run, renderer } = setup({ rules });
    session.start(-1000);
    run(13000);
    // A lazer play’s total is its own score: Hidden’s 1.04, and no Classic.
    expect(renderer.last!.hud.standardisedScores!().at(-1)!.value).toBe(session.result.score);
    expect(session.result.score).toBeGreaterThan(1_040_000);
  });

  it('shows the same at a time whether played or moved there', () => {
    for (const time of [500, 1020, 1059, 1500, 1970, 2050, 6500, 12500]) {
      const played = setup({ inputs, mods });
      played.session.start(-1000);
      played.run(time);
      const moved = setup({ inputs, mods });
      moved.session.start(9000);
      moved.run(9100);
      moved.session.moveTo(time);
      moved.session.update();
      expect(widgets(moved.renderer.last!)).toEqual(widgets(played.renderer.last!));
    }
  });
});

describe('a session in which the player fails', () => {
  // Twelve circles nobody clicks: without NF the misses empty the health bar.
  const map = makeMap(
    Array.from({ length: 12 }, (_, i) => `100,100,${1000 + 200 * i},1,0,0:0:0:0:`),
  );

  it('ends at the fail, like a completed playback', () => {
    const { session, run, completed } = setup({ beatmap: map, inputs: [] });
    session.start(0);
    run(5000);
    expect(session.game.failed).toBe(true);
    expect(session.status).toBe('completed');
    expect(completed()).toBe(1);
  });

  it('stops the fail sound with a pause or a move, however long ago it began', () => {
    for (const leave of ['pause', 'stop', 'moveTo'] as const) {
      const { session, run, hitSounds } = setup({ beatmap: map, inputs: [] });
      session.start(0);
      run(5000);
      expect(hitSounds.calls).toContain('failsound');
      // Far beyond what a short sound is kept for: a skin's fail sound can be a piece of music.
      run(45_000, 500);
      expect(hitSounds.calls, leave).toContain('failsound');
      if (leave === 'moveTo') session.moveTo(100);
      else session[leave]();
      expect(hitSounds.calls, leave).not.toContain('failsound');
    }
  });

  it('keeps the fail sound when paused with keepSounds, and stops it with the next plain pause', () => {
    const { session, run, hitSounds } = setup({ beatmap: map, inputs: [] });
    session.start(0);
    run(5000);
    expect(hitSounds.calls).toContain('failsound');
    // The effect's own pause at its end: the play stops, the sound goes on.
    session.pause({ keepSounds: true });
    expect(session.playing).toBe(false);
    expect(hitSounds.calls).toContain('failsound');
    // The user pauses, moves or leaves: it stops.
    session.pause();
    expect(hitSounds.calls).not.toContain('failsound');
  });

  it('goes on to judge everything, without the fail sound, when the play was marked failed only', () => {
    const rules = createRules({ client: 'lazer', continuesAfterFail: true });
    const { session, run, hitSounds, completed } = setup({ beatmap: map, inputs: [], rules });
    session.start(0);
    run(5000);
    expect(session.game.failed).toBe(false);
    expect(session.game.counts.countMiss).toBe(12);
    expect(session.game.health).toBe(0);
    expect(hitSounds.calls).not.toContain('failsound');
    // It ends with its last object, as a play that passed does.
    expect(session.status).toBe('completed');
    expect(completed()).toBe(1);
  });

  it('ends as soon as it begins when moved past the fail', () => {
    const { session, completed } = setup({ beatmap: map, inputs: [] });
    session.moveTo(5000);
    expect(session.game.failed).toBe(true);
    expect(session.status).toBe('idle');
    session.begin();
    expect(session.status).toBe('completed');
    expect(completed()).toBe(1);
  });
});

describe('pausing and the playback speed', () => {
  it('stops the music and the loops while paused', () => {
    const { session, run, music, hitSounds } = setup();
    session.start(-1000);
    // In the middle of the slider: its slide sound loops.
    run(2500);
    expect(hitSounds.sliding).toBe(true);
    expect(session.pause()).toBe(true);
    expect(music.isPlaying).toBe(false);
    expect(hitSounds.sliding).toBe(false);
    expect(session.pause()).toBe(false);
    session.resume();
    expect(music.isPlaying).toBe(true);
  });

  it('stops music that runs while the session is paused (a resume that failed halfway)', () => {
    const { session, run, music } = setup();
    session.start(-1000);
    run(500);
    session.pause();
    // The music started, then failed: the session stays paused.
    const resume = music.resume;
    music.resume = () => {
      resume.call(music);
      throw new Error('cannot schedule');
    };
    expect(() => session.resume()).toThrow('cannot schedule');
    expect(session.status).toBe('paused');
    // Play / pause shows it playing; pausing stops it, and play works again.
    expect(session.playing).toBe(true);
    expect(session.pause()).toBe(true);
    expect(music.isPlaying).toBe(false);
    music.resume = resume;
    session.resume();
    expect(session.status).toBe('running');
    expect(music.isPlaying).toBe(true);
  });

  it('loops the spinner sound while Auto spins', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(8000);
    expect(hitSounds.loops).toBe(1);
    run(12500);
    expect(hitSounds.loops).toBe(0);
  });

  it('multiplies the clock rate by the playback speed', () => {
    const { session, music } = setup();
    expect(music.rate).toBe(1);
    session.setPlaybackSpeed(2);
    expect(music.rate).toBe(2);
    expect(session.playbackSpeed).toBe(2);
    session.setPlaybackSpeed(0);
    session.setPlaybackSpeed(Number.NaN);
    expect(music.rate).toBe(2);
  });

  it("runs the clock at the mods' rate, times the playback speed", () => {
    const dt = setup({ mods: [{ acronym: 'DT' }] });
    expect(dt.music.rate).toBe(1.5);
    dt.session.setPlaybackSpeed(2);
    expect(dt.music.rate).toBe(3);
    const slow = setup({ mods: [{ acronym: 'HT', settings: { speed_change: 0.6 } }] });
    expect(slow.music.rate).toBeCloseTo(0.6);
  });

  it("gives the music the mods' pitch, which the playback speed keeps", () => {
    const cases: [AppliedMod[], number, number][] = [
      [[], 1, 1],
      [[{ acronym: 'DT' }], 1.5, 1],
      [[{ acronym: 'HT' }], 0.75, 1],
      [[{ acronym: 'NC' }], 1.5, 1.5],
      [[{ acronym: 'DC' }], 0.75, 0.75],
    ];
    for (const [mods, rate, pitch] of cases) {
      const { session, music } = setup({ mods });
      expect([music.rate, music.pitch]).toEqual([rate, pitch]);
      session.setPlaybackSpeed(0.5);
      expect([music.rate, music.pitch]).toEqual([rate * 0.5, pitch]);
    }
  });
});

describe('scheduling the sounds', () => {
  it('schedules each sound ahead of the frame that reaches it, at its time on the audio clock', () => {
    const { session, music, run, hitSounds } = setup();
    session.start(-1000);
    // The circle at 1000 is due within the lookahead of a frame at 950.
    run(1000 - SOUND_LOOKAHEAD_MS / 2);
    expect(hitSounds.played).toEqual([
      { name: 'hit 8', when: expect.closeTo(CONTEXT_ORIGIN + 2, 9), cancelled: false },
    ]);
    expect(music.contextTimeAt(1000)).toBeCloseTo(CONTEXT_ORIGIN + 2, 9);
    // Not again when the clock gets there.
    run(1200);
    expect(hitSounds.calls).toEqual(['hit 8']);
  });

  it('does not schedule further ahead than the lookahead', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(1000 - SOUND_LOOKAHEAD_MS - 20);
    expect(hitSounds.played).toEqual([]);
  });

  it('schedules on the clock of the playback speed', () => {
    const { session, run, hitSounds } = setup();
    session.setPlaybackSpeed(2);
    session.start(-1000);
    // Twice the beatmap time passes in the same real lookahead.
    run(1000 - SOUND_LOOKAHEAD_MS * 1.5);
    expect(hitSounds.played).toEqual([
      { name: 'hit 8', when: expect.closeTo(CONTEXT_ORIGIN + 1, 9), cancelled: false },
    ]);
  });

  it('cancels sounds after the pause and schedules them again on resume', () => {
    const { session, music, run, hitSounds } = setup();
    session.start(-1000);
    run(960);
    session.pause();
    expect(hitSounds.played).toEqual([
      { name: 'hit 8', when: expect.any(Number), cancelled: true },
    ]);
    // A second later in real time.
    music.time = 960;
    session.resume();
    run(980);
    expect(hitSounds.played[1]).toEqual({
      name: 'hit 8',
      when: expect.closeTo(music.contextTimeAt(1000)!, 9),
      cancelled: false,
    });
    run(13000);
    // Every sound once, as without the pause.
    expect(hitSounds.calls.filter((call) => call.startsWith('hit'))).toHaveLength(1 + 4 + 1);
  });

  it('plays the sounds up to the pause, and stops them with it', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(990);
    // Paused after the circle's time: its sound had begun, and the pause stops it.
    run(1001, 11);
    expect(hitSounds.calls).toEqual(['hit 8']);
    session.pause();
    expect(hitSounds.played.map((sound) => [sound.name, sound.cancelled])).toEqual([
      ['hit 8', true],
    ]);
  });

  it('stops a sound the clock has reached when moved, and when stopped', () => {
    for (const leave of ['moveTo', 'stop', 'prepare'] as const) {
      const { session, run, hitSounds } = setup();
      session.start(-1000);
      run(990);
      run(1001, 11);
      expect(hitSounds.calls).toEqual(['hit 8']);
      if (leave === 'stop') session.stop();
      else session[leave](3000);
      expect(hitSounds.calls, leave).toEqual([]);
    }
  });

  it('reschedules the sounds ahead when the speed changes', () => {
    const { session, music, run, hitSounds } = setup();
    session.start(-1000);
    run(960);
    session.setPlaybackSpeed(2);
    expect(hitSounds.played[0]!.cancelled).toBe(true);
    run(976);
    expect(hitSounds.played[1]).toEqual({
      name: 'hit 8',
      when: expect.closeTo(music.contextTimeAt(1000)!, 9),
      cancelled: false,
    });
  });

  it('cancels the scheduled sounds when moved, and plays on from the target', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(960);
    session.moveTo(1000);
    expect(hitSounds.played[0]!.cancelled).toBe(true);
    run(2100);
    // The circle at the target itself was played silently; the slider's head was not.
    expect(hitSounds.calls).toEqual(['hit 2']);
  });

  it('cancels the scheduled sounds when stopped', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(960);
    session.stop();
    expect(hitSounds.calls).toEqual([]);
  });
});

describe('the audio offset of the preview', () => {
  it('draws and judges ahead of the music by a positive offset, the sounds on the music', () => {
    const { session, music, run, renderer, hitSounds } = setup({ audioOffsetMs: 40 });
    session.start(-1000);
    run(500);
    expect(renderer.last?.time).toBe(540);
    // The circle at 1000 is judged when the picture reaches it, 40 ms before the music does.
    run(955);
    expect(session.game.combo).toBe(0);
    run(962);
    expect(session.game.combo).toBe(1);
    expect(hitSounds.played[0]?.when).toBeCloseTo(music.contextTimeAt(1000)!, 9);
  });

  it('draws behind the music by a negative offset, scaled by the playback speed', () => {
    const { session, run, renderer } = setup({ audioOffsetMs: -50 });
    session.setPlaybackSpeed(2);
    session.start(-1000);
    run(500);
    expect(renderer.last?.time).toBe(400);
  });
});

describe('the hit sounds of each moment', () => {
  /** The circle is at 1 s, the spinner at the end: the first player hears the first part, the second the rest. */
  function twoPlayers(split: number) {
    const first = new FakeHitSounds();
    const second = new FakeHitSounds();
    const chosen = (time: number, fail: 'play' | 'fail') => {
      void fail;
      return time < split
        ? { player: first, spinnerFrequencyModulate: true }
        : { player: second, spinnerFrequencyModulate: false };
    };
    return { first, second, hitSoundsAt: chosen };
  }

  it('plays each sound with the player chosen for its time, and the skin sounds too', () => {
    const { first, second, hitSoundsAt } = twoPlayers(4000);
    const { session, run } = setup({ hitSoundsAt });
    session.start(-1000);
    run(13000);
    // The circle (1 s) and the slider's head are in the first part; the spinner is in the second.
    expect(first.calls[0]).toBe('hit 8');
    expect(first.calls).not.toContain('spinnerbonus');
    expect(second.calls).toContain('spinnerbonus');
    expect(second.calls).toContain('hit 10');
    // Every sound of the play went to one of them, once.
    const hits = [...first.calls, ...second.calls].filter((call) => call.startsWith('hit'));
    expect(hits.length).toBe(1 + 4 + 1);
  });

  it('plays each sound at the level the project’s mix has at its time', () => {
    const player = new FakeHitSounds();
    const { session, run } = setup({
      // The level falls with time like a fade out: 0.5 up to 4 s, 0.25 after.
      hitSoundsAt: (time) => ({
        player,
        spinnerFrequencyModulate: true,
        level: time < 4000 ? { hit: 0.5, effect: 0.1 } : { hit: 0.25, effect: 0.2 },
      }),
    });
    session.start(-1000);
    run(13000);
    expect(player.levels[0]).toBe(0.5);
    expect(player.levels.at(-1)).toBeDefined();
    expect(new Set(player.levels)).toEqual(new Set([0.5, 0.25, 0.2]));
  });

  it('keeps the slide and spin loops at the mix’s level while they play', () => {
    const player = new FakeHitSounds();
    const { session, run } = setup({
      hitSoundsAt: (time) => ({
        player,
        spinnerFrequencyModulate: true,
        // The slide crosses the first change (4 s), the spinner the second (10 s).
        level: { hit: time < 4000 ? 0.5 : 0.25, effect: time < 10000 ? 0.1 : 0.2 },
      }),
    });
    session.start(-1000);
    run(13000);
    // The slide is asked for at every frame with the level of that moment, so it can follow it
    // (that the loop's gain then follows is shown in the hit sound player's tests).
    expect(new Set(player.slideLevels)).toEqual(new Set([0.5, 0.25]));
    expect(player.slideLevels.length).toBeGreaterThan(10);
    // The spin loop gets the effects level of each frame.
    expect(new Set(player.spinVolumes)).toEqual(new Set([0.1, 0.2]));
    expect(player.spinVolumes.length).toBeGreaterThan(10);
  });

  it('gives the song the mix’s gain of each time, and keeps it the clock', () => {
    const { session, run, music } = setup({
      musicLevelAt: (time) => (time < 4000 ? 0.5 : 0),
    });
    session.start(-1000);
    run(3000);
    expect(music.mix).toBe(0.5);
    run(6000);
    expect(music.mix).toBe(0);
    expect(music.time).toBe(6000);
  });

  it('slows the song, its pitch with it, as the video’s failure does, in steps', () => {
    const { session, run, music } = setup({
      songSpeedAt: (time) => (time < 3000 ? 1 : Math.max(0, 1 - (time - 3000) / 1000)),
    });
    session.start(-1000);
    run(2900);
    expect(music.rate).toBe(1);
    run(3500);
    expect(music.rate).toBeCloseTo(0.5, 1);
    expect(music.pitch).toBeCloseTo(music.rate, 9);
    // Never to a standstill: the rate has a floor.
    run(3999);
    expect(music.rate).toBeGreaterThan(0);
    expect(music.rate).toBeLessThan(0.1);
  });

  it('crossfades the stepped slow-down of a stretched song instead of restarting it', () => {
    const { session, run, music } = setup({
      songSpeedAt: (time) => (time < 3000 ? 1 : Math.max(0, 1 - (time - 3000) / 1000)),
    });
    const steps = music.crossfaded;
    session.start(-1000);
    run(3500);
    expect(steps.length).toBeGreaterThan(5);
    // Steps of 1/32 of the speed, the pitch with the speed.
    for (const [rate, pitch] of steps) {
      expect(rate * 32).toBeCloseTo(Math.round(rate * 32), 9);
      expect(pitch).toBeCloseTo(rate, 9);
    }
    expect(steps.at(-1)![0]).toBeCloseTo(0.5, 1);
  });

  it('glides the song’s rate without a restart where the music can, and floors it', () => {
    const { session, run, music } = setup({
      songSpeedAt: (time) => (time < 3000 ? 1 : Math.max(0, 1 - (time - 3000) / 1000)),
    });
    music.glide = true;
    session.start(-1000);
    run(2900);
    expect(music.glided).toEqual([]);
    run(3500);
    expect(music.glided.length).toBeGreaterThan(5);
    expect(music.rate).toBeCloseTo(0.5, 1);
    run(3999);
    expect(music.rate).toBeCloseTo(1 / 32, 6);
  });

  it('gives the song its own speed back when it is moved, and keeps the slow-down through a new preview speed', () => {
    const { session, run, music } = setup({ songSpeedAt: (time) => (time < 3000 ? 1 : 0.5) });
    session.start(-1000);
    run(3500);
    expect(music.rate).toBeCloseTo(0.5, 6);
    session.setPlaybackSpeed(2);
    expect([music.rate, music.pitch]).toEqual([1, 0.5]);
    session.pause();
    session.start(-1000);
    expect([music.rate, music.pitch]).toEqual([2, 1]);
  });

  it('keeps the spin sound of the skin that chose it: the pitch rises only where its skin says', () => {
    const { first, second, hitSoundsAt } = twoPlayers(4000);
    const { session, run } = setup({ hitSoundsAt });
    session.start(-1000);
    run(11900);
    expect(first.spinRates).toEqual([]);
    expect(new Set(second.spinRates)).toEqual(new Set([1]));
  });

  it('asks for the failure’s player for the failsound, and plays with its own where none is chosen', () => {
    const asked: string[] = [];
    const { session, run, hitSounds } = setup({
      hitSoundsAt: (_time, part) => {
        asked.push(part);
        return null;
      },
    });
    session.start(-1000);
    run(1200);
    expect(asked).toContain('play');
    expect(hitSounds.calls).toContain('hit 8');
  });
});

describe('the moments the project has no game sound at', () => {
  /** Silent from `from` to `to` (beatmap ms), the playback's own sounds elsewhere. */
  const silentBetween = (from: number, to: number): SessionOptions['hitSoundsAt'] => {
    return (time) => (time >= from && time < to ? NO_HIT_SOUNDS : null);
  };

  it('plays no hit sound, tick, combo break, failsound or loop where there is none', () => {
    const { session, run, hitSounds } = setup({ hitSoundsAt: () => NO_HIT_SOUNDS });
    session.start(-1000);
    run(13000);
    expect(session.game.counts.count300).toBe(3);
    expect(hitSounds.played).toEqual([]);
    expect(hitSounds.sliding).toBe(false);
    expect(hitSounds.loops).toBe(0);
    expect(hitSounds.spinRates).toEqual([]);
  });

  it('plays the sounds on either side of a gap and none inside it', () => {
    // The gap holds the whole slider: its head, ticks, repeats and tail.
    const { session, run, hitSounds } = setup({ hitSoundsAt: silentBetween(1500, 5900) });
    session.start(-1000);
    run(13000);
    const hits = hitSounds.calls.filter((call) => call.startsWith('hit'));
    // The circle and the spinner are heard; the slider's four hits are not.
    expect(hits).toEqual(['hit 8', 'hit 4']);
    expect(hitSounds.calls).not.toContain('tick');
  });

  it('stops the slide and the spin that are on when the game sound ends, and starts neither inside the gap', () => {
    let silent = false;
    const { session, run, hitSounds } = setup({
      hitSoundsAt: () => (silent ? NO_HIT_SOUNDS : null),
    });
    session.start(-1000);
    run(2500);
    expect(hitSounds.sliding).toBe(true);
    silent = true;
    run(2600);
    expect(hitSounds.sliding).toBe(false);
    silent = false;
    run(2700);
    expect(hitSounds.sliding).toBe(true);
    run(7000);
    expect(hitSounds.loops).toBe(1);
    silent = true;
    run(7100);
    expect(hitSounds.loops).toBe(0);
    run(9000);
    expect(hitSounds.loops).toBe(0);
    silent = false;
    run(9100);
    expect(hitSounds.loops).toBe(1);
  });
});

describe('the loops of a session that is not running', () => {
  it('does not start them while idle', () => {
    const { session, hitSounds } = setup();
    // In the middle of the slider and of the spinner, not started.
    session.prepare(2500);
    session.update();
    session.prepare(8000);
    session.update();
    expect(hitSounds.sliding).toBe(false);
    expect(hitSounds.loops).toBe(0);
  });

  it('does not restart them while paused', () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(8000);
    session.pause();
    session.update();
    expect(hitSounds.loops).toBe(0);
  });
});

describe('the spin sound', () => {
  it("rises in pitch with the spinner, from stable's 20 000 Hz", () => {
    const { session, run, hitSounds } = setup();
    session.start(-1000);
    run(6100);
    run(11900);
    const rates = hitSounds.spinRates;
    expect(rates[0]).toBeGreaterThanOrEqual(20_000 / 44_100);
    expect(rates[0]).toBeLessThan(0.6);
    expect(rates.at(-1)).toBeGreaterThan(1);
    expect(rates.every((rate, i) => i === 0 || rate >= rates[i - 1]!)).toBe(true);
  });

  it('keeps its pitch when the skin turns SpinnerFrequencyModulate off', () => {
    const { session, run, hitSounds } = setup({ spinnerFrequencyModulate: false });
    session.start(-1000);
    run(11900);
    expect(new Set(hitSounds.spinRates)).toEqual(new Set([1]));
  });
});

describe('the end of an attempt', () => {
  it('pauses as a completed playback when the pause judges the last object', () => {
    const { session, music, run, completed } = setup();
    session.start(-1000);
    run(11900);
    expect(session.status).toBe('running');
    music.time = 12400;
    expect(session.pause()).toBe(true);
    expect(session.status).toBe('completed');
    expect(completed()).toBe(1);
    expect(music.isPlaying).toBe(false);
  });

  it('draws the cursor released once everything is judged', () => {
    const { session, run, renderer } = setup();
    session.start(-1000);
    run(13000);
    expect(session.status).toBe('completed');
    expect(renderer.last!.cursor!.pressed).toBe(false);
  });

  it('moves to an input at the target with that input applied', () => {
    const { session, renderer } = setup();
    // Auto presses for the circle exactly at its time.
    session.prepare(1000);
    session.update();
    expect(renderer.last!.objects[0]!.result).toBe(300);
  });
});

describe('a play judged between its frames (lazer)', () => {
  const rules = createRules({ client: 'lazer' });

  it('feeds the engine the updates between frames up to the clock', () => {
    const at = (time: number, x: number): GameFrame => ({
      time,
      position: { x, y: 100 },
      keys: [],
    });
    const { session, music } = setup({ rules, frames: [at(0, 0), at(1000, 100), at(2000, 100)] });
    session.start(-1000);
    music.time = 500.4;
    session.update();
    // The last update is at 500 ms (one every millisecond), halfway along.
    expect(session.game.cursor.x).toBe(50);
    music.time = 1000;
    session.update();
    expect(session.game.cursor.x).toBe(100);
  });

  it('plays as it was recorded, also after moving back', () => {
    const beatmap = makeMap([CIRCLE, SLIDER, SPINNER]);
    // Auto's frames, thinned to every key change and one frame in six.
    const frames = framesFromInputs(generateAutoInputs(beatmap)).filter(
      (frame, index, all) => index % 6 === 0 || frame.keys.join() !== all[index - 1]?.keys.join(),
    );
    const { session, run } = setup({ beatmap, rules, frames });
    const recorded = createGame(beatmap, { rules });
    recordPlay(recorded, framesWithUpdates(frames, rules.updates));
    session.start(-1000);
    run(4000);
    session.moveTo(1500);
    run(13000, 7);
    expect(session.status).toBe('completed');
    expect(session.game.statistics).toEqual(recorded.statistics);
    expect(session.game.maxCombo).toBe(recorded.maxCombo);
    expect(session.game.score).toBe(recorded.score);
  });
});

describe('the information widgets of a session', () => {
  const sources = (introStart: number): WidgetSources => ({
    client: 'stable',
    mods: [],
    clockRate: 1,
    firstObjectTime: 1000,
    lastObjectEnd: 12000,
    introStart,
    bpm: [{ time: 0, value: 120 }],
    difficulty: null,
    performance: {
      points: [
        { time: 1000, starRating: 1, pp: 2, fcPp: 7 },
        { time: 3000, starRating: 2, pp: 5, fcPp: 5 },
      ],
      finalPp: 5,
      fcPp: 5,
      ssPp: 5,
      calculatorVersion: '1',
    },
    boards: () => null,
    player: null,
    playerName: 'Auto',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
  });

  it('show nothing until the sources are loaded, then the values at the frame’s time', () => {
    const feed = new WidgetFeed();
    const { session, run, renderer, introStart } = setup({ widgets: feed });
    session.start(-1000);
    run(500);
    expect(renderer.last!.hud.widgets).toBeNull();
    expect(renderer.last!.hud.widgetSources).toBeNull();
    feed.sources = sources(introStart);
    run(4000);
    const hud = renderer.last!.hud;
    expect(hud.widgetSources).toBe(feed.sources);
    expect(hud.widgets).toMatchObject({
      time: 4000,
      bpm: 120,
      stars: 2,
      pp: { current: 5, fc: 5, ss: 5, fcNow: 5 },
      health: session.game.health,
    });
    expect(hud.widgets!.progress.fraction).toBeCloseTo(3000 / 11000, 10);
  });

  it('give the style packs the history of the pp once the sources are loaded', () => {
    const feed = new WidgetFeed();
    const { session, run, renderer, introStart } = setup({ widgets: feed });
    session.start(-1000);
    run(500);
    const play = renderer.last!.hud.packPlay!.get();
    expect(play.valueAt('pp', 2000)).toBeNull();
    feed.sources = sources(introStart);
    expect(play.valueAt('pp', 999)).toBe(0);
    expect(play.valueAt('pp', 1000)).toBe(2);
    expect(play.valueAt('pp', 3000)).toBe(5);
    expect(play.valueAt('pp.fcNow', 999)).toBe(5);
    expect(play.valueAt('pp.fcNow', 1000)).toBe(7);
    expect(play.valueAt('pp.fcNow', 3000)).toBe(5);
  });

  it('give the style packs the places of the play’s row once the leaderboard is loaded', () => {
    const feed = new WidgetFeed();
    const { session, run, renderer, introStart } = setup({ widgets: feed });
    session.start(-1000);
    run(500);
    const play = renderer.last!.hud.packPlay!.get();
    expect(play.through(null).places()).toBeNull();
    // Two scores of 4 pp and 1 pp: the pp 2 of the play at 1000 ms passes the one of 1, the 5 of
    // 3000 ms passes both.
    const scores = [4, 1].map((pp, index) => ({
      scoreId: index,
      user: { userId: index + 1, username: `Rival${index}`, countryCode: 'NZ', avatarUrl: null },
      mods: [],
      statistics: { miss: 0 },
      maxCombo: 10,
      accuracy: 1,
      rank: 'A',
      pp,
      totalScore: 1000 - index,
      legacyTotalScore: 1000 - index,
    })) as unknown as OsuScore[];
    const board = { scores, order: 'pp' as const };
    const loaded = { ...sources(introStart), boards: () => board };
    feed.sources = loaded;
    const line = play.through(loaded).places()!;
    const placeAt = (time: number): number | undefined =>
      line.smoothed(time, { duration: 0, places: 4, stretch: 3 }, 2)?.place;
    expect([999, 1000, 2999, 3000].map(placeAt)).toEqual([2, 1, 1, 0]);
    // The same timeline for the same leaderboard, when the sources are made again.
    expect(play.through({ ...loaded, avatars: [] }).places()).toBe(line);
  });

  it('show the rank F from where a play that goes on is marked failed, and not before', () => {
    const rank = createRules({ client: 'lazer', continuesAfterFail: true });
    const map = makeMap(
      Array.from({ length: 12 }, (_, i) => `100,100,${1000 + 200 * i},1,0,0:0:0:0:`),
    );
    const feed = new WidgetFeed();
    const { session, run, renderer, introStart } = setup({
      beatmap: map,
      inputs: [],
      rules: rank,
      widgets: feed,
    });
    feed.sources = sources(introStart);
    session.start(0);
    let markedAt: number | null = null;
    for (let time = 500; time <= 5000; time += 100) {
      run(time);
      const grade = renderer.last!.hud.widgets!.grade;
      if (session.game.markedFailed) markedAt ??= time;
      expect(grade === 'F', `at ${time}`).toBe(session.game.markedFailed);
    }
    // It was marked part-way, and went on: nothing stopped it.
    expect(markedAt).not.toBeNull();
    expect(markedAt!).toBeGreaterThan(1000);
    expect(session.game.failed).toBe(false);
    // Moved back before the mark, the rank is the play's own again.
    session.moveTo(1000);
    session.update();
    expect(renderer.last!.hud.widgets!.grade).not.toBe('F');
  });

  it('show the same at a time whether played or moved there', () => {
    const feed = sources(playStartTime(makeMap([CIRCLE, SLIDER, SPINNER]), 0));
    const played = setup({ widgets: { sources: feed } });
    played.session.start(-1000);
    played.run(2500);
    const moved = setup({ widgets: { sources: feed } });
    moved.session.start(9000);
    moved.run(9100);
    moved.session.moveTo(2500);
    moved.session.update();
    // The frame's boards are made on demand (a function): what is compared is the rest of it.
    const plain = (frame: NonNullable<HudState['widgets']>) => {
      const { board: _board, ...rest } = frame;
      return rest;
    };
    expect(plain(moved.renderer.last!.hud.widgets!)).toEqual(
      plain(played.renderer.last!.hud.widgets!),
    );
    expect(played.renderer.last!.hud.widgets!.pp.current).toBe(2);
  });

  it('leave the widgets out without a feed', () => {
    const { session, run, renderer } = setup();
    session.start(-1000);
    run(100);
    expect(renderer.last!.hud.widgets).toBeNull();
  });
});

describe('a session that only advances', () => {
  /** Frames every 16 ms up to `until`, each as `how` says; the last frame is always drawn. */
  function play(options: SetupOptions, until: number, how: 'update' | 'advance') {
    const made = setup(options);
    const notified: string[][] = [];
    const render = made.renderer.render.bind(made.renderer);
    made.renderer.render = (frame) => {
      notified.push((frame.notifications ?? []).map((note) => JSON.stringify(note)));
      render(frame);
    };
    made.session.start(-1000);
    while (made.music.time < until) {
      made.music.time = Math.min(until, made.music.time + 16);
      if (how === 'advance' && made.music.time < until) made.session.advance();
      else made.session.update();
    }
    return { ...made, notified };
  }

  /**
   * What a frame shows, but for what is worked out when first read (the history and the score
   * out of a million), which is a different object each time.
   */
  function shown(frame: RenderFrame) {
    const hud = { ...frame.hud, packPlay: null, standardisedScores: null };
    return { ...frame, hud, notifications: [] };
  }

  const MAP = makeMap([CIRCLE, SLIDER, SPINNER]);
  const MISSING: SetupOptions = { beatmap: MAP, inputs: [] };
  /** Clicks on the circle long before its time (it shakes), then hits it late, and nothing else. */
  const SHAKING: SetupOptions = {
    beatmap: MAP,
    inputs: [
      { type: 'move', time: 0, x: 100, y: 100 },
      { type: 'press', time: 450, source: 'auto1' },
      { type: 'release', time: 500, source: 'auto1' },
      { type: 'press', time: 1010, source: 'auto1' },
      { type: 'release', time: 1060, source: 'auto1' },
    ],
  };

  it.each([
    ['an Auto play with a slider and a spinner', { beatmap: MAP }, 12000],
    ['a play that misses everything and fails', MISSING, 12000],
    ['a play that clicks too early', SHAKING, 12000],
    ['a play at the start of its first object', { beatmap: MAP }, 1000],
  ])('goes through frames as drawing them would for %s', (_name, options, until) => {
    const drawn = play(options, until, 'update');
    const advanced = play(options, until, 'advance');
    expect(shown(advanced.renderer.last!)).toEqual(shown(drawn.renderer.last!));
    expect(advanced.session.game.snapshot()).toEqual(drawn.session.game.snapshot());
    expect(advanced.session.status).toBe(drawn.session.status);
    // The frames that were only gone through handed on the same notifications (the shakes).
    expect(advanced.notified).toEqual(drawn.notified);
  });

  it('hands the shakes on from a frame that is only gone through', () => {
    const advanced = play(SHAKING, 1100, 'advance');
    const shakes = advanced.notified.flat().map((note) => JSON.parse(note) as { type: string });
    expect(shakes.length).toBeGreaterThan(0);
    expect(shakes[0]!.type).toBe('shake');
  });

  it('draws no sound and holds no loop', () => {
    const { hitSounds, session, music } = setup({ beatmap: MAP });
    session.start(-1000);
    while (music.time < 7000) {
      music.time += 16;
      session.advance();
    }
    expect(hitSounds.played).toHaveLength(0);
    expect(hitSounds.loops).toBe(0);
    expect(session.game.counts.count300).toBeGreaterThan(0);
  });
});
