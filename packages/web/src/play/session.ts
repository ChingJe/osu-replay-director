/**
 * One loaded playback of a fixed input sequence (Auto's, or a replay's): the
 * engine, the inputs, the music clock, the hit sounds and the renderer,
 * driven once per animation frame.
 *
 * Every frame reads the music clock, feeds the engine the inputs that are
 * due by then, lets the engine process everything up to that time and draws.
 * The engine's events update the per-object play state the renderer draws
 * from.
 *
 * The sounds do not wait for the frame that reaches them: the inputs are
 * fixed, so every sound of the playback is known in advance, and each is
 * scheduled on the audio clock a little ahead, at the exact moment the music
 * reaches its time. Whatever changes that moment (a pause, a move, a speed
 * change) cancels the sounds that have not played yet; they are scheduled
 * again from the new state.
 *
 * Moving to another time starts a fresh attempt held there: a new engine is
 * brought up to the target at once, without a sound, by the same inputs, so
 * everything before it is played exactly as it would have been.
 */

import { clockRate, playInputs } from '@ord/core';
import type { AppliedMod, Game, GameEvent, GameInput, ProcessedBeatmap } from '@ord/core';
import type { HitSoundPlayer } from '../audio/hitsound-player.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import type { SoundHandle } from '../audio/sample-bank.ts';
import type { GameRenderer } from '../render/renderer.ts';
import type { RenderFrame, RenderNotification } from '../render/types.ts';
import { countdownAt, countdownSections } from './countdown.ts';
import type { CountdownSection } from './countdown.ts';
import { PlayStates } from './play-states.ts';
import { songProgressAt, songProgressBounds } from './song-progress.ts';
import type { SongProgressBounds } from './song-progress.ts';
import { playSoundAction, soundTimeline, spinnerSpinRate } from './sounds.ts';
import type { TimedSound } from './sounds.ts';

/**
 * A sound this much older than the clock (in beatmap ms) when its turn comes
 * is not played: the frame came too late for it to mean anything (a long
 * hitch of the page).
 */
export const STALE_SOUND_MS = 250;

/**
 * How far ahead of the clock sounds are scheduled, in real ms. Longer than a
 * frame, so that a sound is on the audio clock before its time comes even
 * when a frame is late; short, so that little is cancelled and scheduled
 * again on a pause or a speed change.
 */
export const SOUND_LOOKAHEAD_MS = 100;

export type SessionStatus = 'idle' | 'running' | 'paused' | 'completed';

/** What the session needs of the renderer. */
export type SessionRenderer = Pick<GameRenderer, 'render' | 'reset'>;

/** What the session needs of the music player. */
export type SessionMusic = Pick<
  MusicPlayer,
  'currentTime' | 'contextTimeAt' | 'pause' | 'resume' | 'seek' | 'setRate' | 'isPlaying'
>;

/** What the session needs of the hit sound player. */
export type SessionHitSounds = Pick<
  HitSoundPlayer,
  | 'playHitSound'
  | 'playSliderTick'
  | 'playSkinSound'
  | 'startSliderSlide'
  | 'stopSliderSlide'
  | 'loopSkinSound'
>;

export interface SessionOptions {
  beatmap: ProcessedBeatmap;
  /** Every input of the play, in time order (beatmap time). */
  inputs: readonly GameInput[];
  /**
   * The mods of the play. They set the clock rate (DT, HT and their speed
   * setting); `createGame` must make engines with the same mods.
   */
  mods: readonly AppliedMod[];
  /**
   * Makes a fresh engine for the beatmap, with the rules and the mods of the
   * play; called once per attempt and once to work out the sounds.
   */
  createGame(): Game;
  /** Where the playback starts from the beginning: the start of the song progress pie's intro. */
  introStart: number;
  renderer: SessionRenderer;
  music: SessionMusic;
  hitSounds: SessionHitSounds;
  /**
   * The skin's `SpinnerFrequencyModulate`: whether the spin sound rises in
   * pitch as the spinner fills up. True when absent, as in stable.
   */
  spinnerFrequencyModulate?: boolean;
  /** Called once per attempt when every object has been judged. */
  onComplete?(): void;
}

export class PlaybackSession {
  private readonly options: SessionOptions;
  private readonly beatmap: ProcessedBeatmap;
  /** The whole input sequence in beatmap time. */
  private readonly inputs: readonly GameInput[];
  /** The next input of `inputs` to feed the engine. */
  private inputIndex = 0;
  /** Beatmap ms per real ms at normal playback speed: the mods' clock rate. */
  private readonly modsRate: number;
  private engine: Game;
  private states: PlayStates;
  private current: SessionStatus = 'idle';
  /** The attempt was moved past the end of the beatmap: it completes as soon as it begins. */
  private completedEarly = false;
  private readonly notifications: RenderNotification[] = [];
  private readonly frame: RenderFrame;
  private spinLoop: SoundHandle | null = null;
  /** Every sound of the playback, in time order. */
  private readonly sounds: readonly TimedSound[];
  /** The next sound of `sounds` to schedule. */
  private soundIndex = 0;
  /** Scheduled sounds whose time the clock may not have reached yet, in time order. */
  private scheduled: { readonly time: number; readonly handle: SoundHandle }[] = [];
  private renderer: SessionRenderer;
  /** Where a countdown shows; set by `prepare`. */
  private countdowns: readonly CountdownSection[] = [];
  private readonly progressBounds: SongProgressBounds;
  /** Playback speed on top of the mods' clock rate (1 = normal). */
  private speed = 1;

  constructor(options: SessionOptions) {
    this.options = options;
    this.renderer = options.renderer;
    this.beatmap = options.beatmap;
    this.inputs = options.inputs;
    this.modsRate = clockRate(options.mods);
    this.sounds = soundTimeline(playInputs(options.createGame(), this.inputs), this.beatmap);
    this.engine = options.createGame();
    this.states = new PlayStates(this.beatmap);
    this.frame = {
      time: 0,
      cursor: null,
      hud: {
        score: 0,
        combo: 0,
        accuracy: 1,
        health: 1,
        showSkip: false,
        countdown: null,
        songProgress: null,
      },
      objects: this.states.objects,
      notifications: this.notifications,
    };
    this.applyRate();
    this.progressBounds = songProgressBounds(this.beatmap, options.introStart);
  }

  get status(): SessionStatus {
    return this.current;
  }

  /** The engine of the current attempt. A new one is created by every `prepare`. */
  get game(): Game {
    return this.engine;
  }

  /** Whether the clock runs (also after everything is judged, while the music plays on). */
  get playing(): boolean {
    return this.options.music.isPlaying;
  }

  /** The beatmap time the music clock is at. */
  get time(): number {
    return this.options.music.currentTime();
  }

  /** The playback speed (1 = normal); it multiplies the mods' clock rate. */
  get playbackSpeed(): number {
    return this.speed;
  }

  setPlaybackSpeed(speed: number): void {
    if (!(speed > 0) || !Number.isFinite(speed)) return;
    this.speed = speed;
    this.applyRate();
  }

  /** Beatmap ms per real ms. */
  private get rate(): number {
    return this.modsRate * this.speed;
  }

  private applyRate(): void {
    const { music } = this.options;
    music.setRate(this.rate);
    // The sounds ahead were scheduled for the old rate.
    if (music.isPlaying) this.cancelSoundsAfter(music.currentTime());
  }

  /**
   * Sets up a fresh attempt held at `time`: a new engine brought up to that
   * time by the inputs (silently), blank state before that, the clock
   * stopped there. Nothing of an earlier attempt survives.
   */
  prepare(time: number): void {
    const { music } = this.options;
    this.stopLoops();
    this.cancelSoundsAfter(Number.NEGATIVE_INFINITY);
    music.pause();
    music.seek(time);
    this.engine = this.options.createGame();
    this.states = new PlayStates(this.beatmap);
    this.frame.objects = this.states.objects;
    // From the start of the playback rather than from `time`: the intro's
    // countdown reads the same wherever the playback is moved to.
    this.countdowns = countdownSections(this.beatmap, this.options.introStart, this.modsRate);
    this.inputIndex = 0;
    this.completedEarly = false;
    this.notifications.length = 0;
    this.renderer.reset();
    this.current = 'idle';
    this.catchUp(time);
    // What happened up to and with `time` was silent.
    this.soundIndex = this.firstSoundAfter(time);
  }

  /** Starts the clock of a prepared attempt. */
  begin(): void {
    if (this.current !== 'idle') return;
    this.options.music.resume();
    this.current = 'running';
    if (this.completedEarly) this.complete();
  }

  /** `prepare` and `begin` in one: plays from `time`. */
  start(time: number): void {
    this.prepare(time);
    this.begin();
  }

  /**
   * Moves to `time`. A playback whose clock was running runs on from there at
   * once; any other stands at `time`.
   */
  moveTo(time: number): void {
    const playing = this.options.music.isPlaying;
    this.prepare(time);
    if (playing) this.begin();
  }

  /** Pauses the clock. Returns false when it was not running. */
  pause(): boolean {
    const { music } = this.options;
    if (this.current === 'completed') {
      // Everything is judged; only the music and the last animations run on.
      if (!music.isPlaying) return false;
      this.holdMusic();
      return true;
    }
    if (this.current !== 'running') return false;
    // Everything up to the pause still happens, with its sounds.
    const now = music.currentTime();
    this.process(now);
    this.scheduleSounds(now);
    // The last object was judged just now: pause as a completed playback.
    if (this.current !== 'running') return this.pause();
    this.holdMusic();
    this.stopLoops();
    this.current = 'paused';
    return true;
  }

  /** Pauses the music and cancels the sounds after the time it holds at. */
  private holdMusic(): void {
    const { music } = this.options;
    music.pause();
    this.cancelSoundsAfter(music.currentTime());
  }

  /** Continues after `pause`. */
  resume(): void {
    if (this.current === 'completed') {
      this.options.music.resume();
      return;
    }
    if (this.current !== 'paused') return;
    this.options.music.resume();
    this.current = 'running';
  }

  /** Stops the music and the loops. The renderer and audio objects are the owner's to release. */
  stop(): void {
    this.stopLoops();
    this.holdMusic();
    if (this.current === 'running') this.current = 'paused';
  }

  /** Draws with another renderer from now on (the old one lost its WebGL context). */
  setRenderer(renderer: SessionRenderer): void {
    this.renderer = renderer;
  }

  /** One animation frame: process what happened since the last one and draw. */
  update(): void {
    const { music } = this.options;
    const now = music.currentTime();
    if (this.current === 'running' || this.current === 'completed') this.process(now);
    if (music.isPlaying) this.scheduleSounds(now);
    this.draw(now);
  }

  /** Brings the fresh engine up to `target` with the inputs, without a sound. */
  private catchUp(target: number): void {
    const inputs = this.inputs;
    const engine = this.engine;
    const events: GameEvent[] = [];
    let index = 0;
    // Up to and with the target, as a frame at that time would have it.
    while (index < inputs.length && inputs[index]!.time <= target) {
      for (const event of engine.applyInput(inputs[index++]!)) events.push(event);
    }
    for (const event of engine.advance(target)) events.push(event);
    this.inputIndex = index;
    for (const event of events) {
      this.states.apply(event);
      if (event.type === 'completed') this.completedEarly = true;
    }
  }

  /** Brings the engine up to `now`: the inputs due by then, then everything that happens by itself. */
  private process(now: number): void {
    const engine = this.engine;
    const events: GameEvent[] = [];
    const inputs = this.inputs;
    while (this.inputIndex < inputs.length && inputs[this.inputIndex]!.time <= now) {
      for (const event of engine.applyInput(inputs[this.inputIndex++]!)) events.push(event);
    }
    for (const event of engine.advance(now)) events.push(event);
    this.handle(events);
  }

  private handle(events: readonly GameEvent[]): void {
    for (const event of events) {
      this.states.apply(event);
      if (event.type === 'shake') {
        this.notifications.push({
          type: 'shake',
          objectIndex: event.objectIndex,
          time: event.time,
        });
      } else if (event.type === 'completed') {
        this.complete();
      }
    }
  }

  /**
   * Schedules the sounds up to a little ahead of `now`, each at the context
   * time the music reaches its time.
   */
  private scheduleSounds(now: number): void {
    const { music, hitSounds } = this.options;
    // Sounds the clock has reached are playing or over: not to be cancelled.
    let played = 0;
    while (played < this.scheduled.length && this.scheduled[played]!.time <= now) played++;
    if (played > 0) this.scheduled.splice(0, played);

    const horizon = now + SOUND_LOOKAHEAD_MS * this.rate;
    const sounds = this.sounds;
    while (this.soundIndex < sounds.length && sounds[this.soundIndex]!.time <= horizon) {
      const sound = sounds[this.soundIndex++]!;
      if (now - sound.time > STALE_SOUND_MS) continue;
      const when = music.contextTimeAt(sound.time) ?? undefined;
      const handle = playSoundAction(hitSounds, sound.action, when);
      this.scheduled.push({ time: sound.time, handle });
    }
  }

  /**
   * Cancels the scheduled sounds later than `time`; they are scheduled again
   * when the clock runs on.
   */
  private cancelSoundsAfter(time: number): void {
    const kept: typeof this.scheduled = [];
    for (const entry of this.scheduled) {
      if (entry.time > time) entry.handle.stop();
      else kept.push(entry);
    }
    this.scheduled = kept;
    this.soundIndex = Math.min(this.soundIndex, this.firstSoundAfter(time));
  }

  /** Index of the first sound later than `time` (`sounds.length` when none is). */
  private firstSoundAfter(time: number): number {
    const sounds = this.sounds;
    let low = 0;
    let high = sounds.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (sounds[middle]!.time <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** Every object is judged. The music runs on so that the last animations play out. */
  private complete(): void {
    if (this.current === 'completed') return;
    this.stopLoops();
    this.current = 'completed';
    this.options.onComplete?.();
  }

  /** Keeps the looping sounds in step with what is being tracked and spun. */
  private updateLoops(now: number): void {
    const { hitSounds } = this.options;
    const sliding = this.states.slidingSlider;
    const slider = sliding === null ? undefined : this.beatmap.hitObjects[sliding];
    // Asked for on every frame of tracking: the player starts it once its samples are there.
    if (slider) hitSounds.startSliderSlide(slider.hitSound);
    else hitSounds.stopSliderSlide();

    const spinning = this.states.spinningSpinner(this.engine.objects, now);
    if (spinning !== null && this.spinLoop === null) {
      this.spinLoop = hitSounds.loopSkinSound('spinnerspin');
    } else if (spinning === null && this.spinLoop !== null) {
      this.spinLoop.stop();
      this.spinLoop = null;
    }
    const state = spinning === null ? undefined : this.engine.objects[spinning];
    if (this.spinLoop !== null && state?.kind === 'spinner') {
      this.spinLoop.setRate(
        this.options.spinnerFrequencyModulate === false ? 1 : spinnerSpinRate(state),
      );
    }
  }

  private stopLoops(): void {
    this.options.hitSounds.stopSliderSlide();
    this.spinLoop?.stop();
    this.spinLoop = null;
  }

  private draw(now: number): void {
    const engine = this.engine;
    if (this.current === 'running') this.updateLoops(now);
    this.states.syncSpinners(engine.objects);

    const frame = this.frame;
    const hud = frame.hud;
    frame.time = now;
    hud.score = engine.score;
    hud.combo = engine.combo;
    hud.accuracy = engine.accuracy;
    hud.health = engine.health;
    hud.showSkip = this.current !== 'completed' && engine.canSkip(now);
    hud.countdown =
      this.current === 'completed' ? null : countdownAt(this.countdowns, now, this.modsRate);
    hud.songProgress = songProgressAt(this.progressBounds, now);
    // The cursor shows whatever the clock does: paused, it stands where it is.
    frame.cursor = {
      x: engine.cursor.x,
      y: engine.cursor.y,
      pressed: this.current !== 'completed' && engine.held,
    };
    this.renderer.render(frame);
    this.notifications.length = 0;
  }
}
