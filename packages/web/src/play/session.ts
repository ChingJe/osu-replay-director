/**
 * One loaded Auto playback: the engine, Auto's inputs, the music clock, the
 * hit sounds and the renderer, driven once per animation frame.
 *
 * Every frame reads the music clock, feeds the engine Auto's inputs that are
 * due by then, lets the engine process everything up to that time and draws.
 * The engine's events update the per-object play state the renderer draws
 * from and play their sounds.
 *
 * Moving to another time starts a fresh attempt held there: the engine is
 * brought up to the target at once, without a sound, by Auto's own inputs,
 * so everything before it is played exactly as it would have been.
 */

import { createGame, generateAutoInputs } from '@ord/core';
import type { AutoCursorOptions, Game, GameEvent, GameInput, ProcessedBeatmap } from '@ord/core';
import type { HitSoundPlayer } from '../audio/hitsound-player.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import type { LoopHandle } from '../audio/sample-bank.ts';
import type { GameRenderer } from '../render/renderer.ts';
import type { RenderFrame, RenderNotification } from '../render/types.ts';
import { countdownAt, countdownSections } from './countdown.ts';
import type { CountdownSection } from './countdown.ts';
import { PlayStates } from './play-states.ts';
import { songProgressAt, songProgressBounds } from './song-progress.ts';
import type { SongProgressBounds } from './song-progress.ts';
import { playSoundAction, soundActionFor } from './sounds.ts';

/**
 * An event this much older than the clock (in beatmap ms) is not sounded: the
 * frame came too late for the sound to mean anything (a long hitch, or a
 * playback speed so high that a frame covers several objects).
 */
export const STALE_SOUND_MS = 250;

export type SessionStatus = 'idle' | 'running' | 'paused' | 'completed';

/** What the session needs of the renderer. */
export type SessionRenderer = Pick<GameRenderer, 'render' | 'reset'>;

/** What the session needs of the music player. */
export type SessionMusic = Pick<
  MusicPlayer,
  'currentTime' | 'pause' | 'resume' | 'seek' | 'setRate' | 'isPlaying'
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
  /** Where the playback starts from the beginning: the start of the song progress pie's intro. */
  introStart: number;
  /** How Auto's cursor moves; the core's default when absent. */
  autoCursor?: AutoCursorOptions;
  renderer: SessionRenderer;
  music: SessionMusic;
  hitSounds: SessionHitSounds;
  /** Called once per attempt when every object has been judged. */
  onComplete?(): void;
}

export class AutoSession {
  private readonly options: SessionOptions;
  private readonly beatmap: ProcessedBeatmap;
  /** Auto's whole input sequence in beatmap time. */
  private readonly autoInputs: readonly GameInput[];
  private autoIndex = 0;
  private engine: Game;
  private states: PlayStates;
  private current: SessionStatus = 'idle';
  /** The attempt was moved past the end of the beatmap: it completes as soon as it begins. */
  private completedEarly = false;
  private readonly notifications: RenderNotification[] = [];
  private readonly frame: RenderFrame;
  private spinLoop: LoopHandle | null = null;
  private renderer: SessionRenderer;
  /** Where a countdown shows; set by `prepare`. */
  private countdowns: readonly CountdownSection[] = [];
  private readonly progressBounds: SongProgressBounds;
  /** Playback speed on top of the engine's own clock rate (1 = normal). */
  private speed = 1;

  constructor(options: SessionOptions) {
    this.options = options;
    this.renderer = options.renderer;
    this.beatmap = options.beatmap;
    this.autoInputs = generateAutoInputs(
      this.beatmap,
      options.autoCursor ? { cursor: options.autoCursor } : {},
    );
    this.engine = createGame(this.beatmap);
    this.states = new PlayStates(this.beatmap);
    this.frame = {
      time: 0,
      cursor: null,
      hud: { score: 0, combo: 0, accuracy: 1, health: 1 },
      showSkip: false,
      countdown: null,
      songProgress: null,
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

  /** The playback speed (1 = normal); it multiplies the engine's own clock rate. */
  get playbackSpeed(): number {
    return this.speed;
  }

  setPlaybackSpeed(speed: number): void {
    if (!(speed > 0) || !Number.isFinite(speed)) return;
    this.speed = speed;
    this.applyRate();
  }

  private applyRate(): void {
    this.options.music.setRate(this.engine.clockRate * this.speed);
  }

  /**
   * Sets up a fresh attempt held at `time`: a new engine brought up to that
   * time by Auto's inputs (silently), blank state before that, the clock
   * stopped there. Nothing of an earlier attempt survives.
   */
  prepare(time: number): void {
    const { music } = this.options;
    this.stopLoops();
    music.pause();
    music.seek(time);
    this.engine = createGame(this.beatmap);
    this.states = new PlayStates(this.beatmap);
    this.frame.objects = this.states.objects;
    // From the start of the playback rather than from `time`: the intro's
    // countdown reads the same wherever the playback is moved to.
    this.countdowns = countdownSections(
      this.beatmap,
      this.options.introStart,
      this.engine.clockRate,
    );
    this.autoIndex = 0;
    this.completedEarly = false;
    this.notifications.length = 0;
    this.renderer.reset();
    this.current = 'idle';
    this.catchUp(time);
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
      music.pause();
      return true;
    }
    if (this.current !== 'running') return false;
    // Everything up to the pause still happens, with its sounds.
    this.process(music.currentTime());
    if (this.current !== 'running') return this.pause();
    music.pause();
    this.stopLoops();
    this.current = 'paused';
    return true;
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
    this.options.music.pause();
    if (this.current === 'running') this.current = 'paused';
  }

  /** Draws with another renderer from now on (the old one lost its WebGL context). */
  setRenderer(renderer: SessionRenderer): void {
    this.renderer = renderer;
  }

  /** One animation frame: process what happened since the last one and draw. */
  update(): void {
    const now = this.options.music.currentTime();
    if (this.current === 'running' || this.current === 'completed') this.process(now);
    this.draw(now);
  }

  /** Brings the fresh engine up to `target` with Auto's inputs, without a sound. */
  private catchUp(target: number): void {
    const inputs = this.autoInputs;
    const engine = this.engine;
    const events: GameEvent[] = [];
    let index = 0;
    // Up to and with the target, as a frame at that time would have it.
    while (index < inputs.length && inputs[index]!.time <= target) {
      for (const event of engine.applyInput(inputs[index++]!)) events.push(event);
    }
    for (const event of engine.advance(target)) events.push(event);
    this.autoIndex = index;
    for (const event of events) {
      this.states.apply(event);
      if (event.type === 'completed') this.completedEarly = true;
    }
  }

  /** Brings the engine up to `now`: Auto's inputs due by then, then everything that happens by itself. */
  private process(now: number): void {
    const engine = this.engine;
    const events: GameEvent[] = [];
    const inputs = this.autoInputs;
    while (this.autoIndex < inputs.length && inputs[this.autoIndex]!.time <= now) {
      for (const event of engine.applyInput(inputs[this.autoIndex++]!)) events.push(event);
    }
    for (const event of engine.advance(now)) events.push(event);
    this.handle(events, now);
  }

  private handle(events: readonly GameEvent[], now: number): void {
    for (const event of events) {
      this.states.apply(event);
      const action = soundActionFor(event, this.beatmap);
      if (action !== null && now - event.time <= STALE_SOUND_MS) {
        playSoundAction(this.options.hitSounds, action);
      }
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

    const spinning = this.states.spinningSpinner(this.engine.objects, now) !== null;
    if (spinning && this.spinLoop === null) {
      this.spinLoop = hitSounds.loopSkinSound('spinnerspin');
    } else if (!spinning && this.spinLoop !== null) {
      this.spinLoop.stop();
      this.spinLoop = null;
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
    frame.time = now;
    frame.hud.score = engine.score;
    frame.hud.combo = engine.combo;
    frame.hud.accuracy = engine.accuracy;
    frame.hud.health = engine.health;
    frame.showSkip = this.current !== 'completed' && engine.canSkip(now);
    frame.countdown =
      this.current === 'completed' ? null : countdownAt(this.countdowns, now, engine.clockRate);
    frame.songProgress = songProgressAt(this.progressBounds, now);
    // Auto's cursor shows whatever the clock does: paused, it stands where it is.
    frame.cursor = {
      x: engine.cursor.x,
      y: engine.cursor.y,
      pressed: this.current !== 'completed' && engine.held,
    };
    this.renderer.render(frame);
    this.notifications.length = 0;
  }
}
