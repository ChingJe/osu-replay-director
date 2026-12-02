/**
 * What the player does, apart from its DOM: the commands of the control bar and the keyboard
 * (play and pause, jumps and frame steps, marker jumps, speed, the HUD), dragging
 * the timeline, swapping in a new session when Auto is generated again, and the frame loop
 * that advances the session and stops drawing once a paused picture has settled (or hands the
 * commands and the frame loop to the studio's preview of the video while it is open). The playback screen (`playback-view.ts`)
 * builds the page, hands the controller the loaded playback and forwards input to it.
 */

import type { GameFrame } from '@ord/core';
import type { GameRenderer } from '../render/renderer.ts';
import type { FailureEffect } from '../scenes/failure-effect.ts';
import type { AudioOutput } from '../audio/output.ts';
import type { ToastKind } from '../messages.ts';
import { stepTarget } from './controls.ts';
import { playbackStart } from '../playback/start-time.ts';
import { clampToTimeline } from '../playback/timeline-range.ts';
import type { PlayerAction } from '../keys/shortcuts.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import type { PlayerPanel } from './player-panel.ts';
import type { ControlledSession, TransportDelegate } from '../playback/transport.ts';
import type { SessionRenderer } from '../playback/session.ts';
import type { AutoGenerations } from './test-hook.ts';

/**
 * While paused, drawing stops this long (real ms) after the last thing that
 * could change the picture: by then the only animations that run in real
 * time while paused, the cursor's trail fading (at most 500 ms) and its
 * press animation, have settled.
 */
export const IDLE_AFTER_MS = 1000;

/**
 * While playing, the audio clock standing still this long (real ms) although the context reads
 * as running means the device stopped answering: the playback pauses and says so. Audio
 * callbacks come every few ms, at most a few hundred on any device.
 */
export const STALL_AFTER_MS = 500;

/**
 * Frames further apart than this (real ms; the window was hidden, or the page busy) restart the
 * watch for a stalled clock: the time between them says nothing about the audio device.
 */
const STALL_WATCH_GAP_MS = 250;

/**
 * What the controller uses of a renderer. A renderer that can show the failure effect also gives
 * its stage, its size and an overlay to put the effect on.
 */
export type ControlledRenderer = SessionRenderer & { setHudShown(shown: boolean): void } & Partial<
    Pick<GameRenderer, 'stageLook' | 'frameSize' | 'setOverlay'>
  >;

/**
 * The failure of the replay played: at `time` (beatmap ms) the player slows the play to a stop
 * over `effectMs` (real ms) with the failure effect `createEffect` makes, and stays there. The
 * part after the fail cannot be played.
 */
export interface FailPlan {
  readonly time: number;
  readonly effectMs: number;
  createEffect(): FailureEffect;
}

/** The failure effect being shown: when it began (real ms) and whether the play has stopped. */
interface FailRun {
  readonly effect: FailureEffect;
  readonly startedAt: number;
  stopped: boolean;
}

/** The speed the play slows to at the end of the failure effect (a clock cannot run at 0). */
const FAIL_MIN_SPEED = 0.02;

/**
 * A loaded playback, as the controller drives it. The controller owns it: its session is
 * replaced when Auto is generated again, its renderer when the WebGL context is restored.
 */
export interface ControlledPlayback<S extends ControlledSession, R extends ControlledRenderer> {
  readonly session: S;
  readonly renderer: R;
  readonly range: TimelineRange;
  /** Where skipping the intro lands (`skipTargetTime`); null when there is nothing to skip to. */
  readonly skipTarget: number | null;
  readonly panel: Pick<PlayerPanel, 'setSpeed' | 'setHudHidden' | 'update' | 'markerJump'>;
  /** A new session of the same playback that plays Auto's `frames`. */
  autoSession(frames: GameFrame[]): S;
  /** The fail of a replay that failed; absent for one that did not and for Auto. */
  readonly fail?: FailPlan;
}

/** Why the speed shortcut does nothing while the studio plays the video (the studio's transport has no speed control). */
const STUDIO_SPEED_NOTE = 'The studio previews at 1×';

/** Schedules the frame loop; the browser's animation frames by default. */
export interface FrameScheduler {
  request(callback: () => void): number;
  cancel(handle: number): void;
  /** Real time in ms. */
  now(): number;
}

const ANIMATION_FRAMES: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
  now: () => performance.now(),
};

export interface PlaybackControllerConfig {
  /** Read on frames that draw nothing, so that the clock's estimate keeps improving. */
  readonly music: { currentTime(): unknown };
  /**
   * The audio output the clock runs on: asked to run on every play command, and watched for
   * stopping by itself.
   */
  readonly output?: Pick<
    AudioOutput,
    'context' | 'running' | 'ensureRunning' | 'markStalled' | 'onStopped'
  >;
  /** Tells the user something (a toast). */
  toast(message: string, kind?: ToastKind): void;
  /** Leaves the playback (Esc). */
  exit(): void;
  /**
   * Whether the intro is skipped automatically ("Skip intro automatically"), read whenever the
   * playback starts from the beginning. False when absent.
   */
  skipIntro?(): boolean;
  readonly scheduler?: FrameScheduler;
  /**
   * The frames per second the picture is drawn at (the setting "Preview frame rate"), read on
   * every frame; a display that shows more frames than that gets the same picture again. Absent:
   * a frame is drawn for every one the display shows.
   */
  previewRate?(): number;
}

/**
 * How early a frame may come and still be the one that is due, ms (at most half the time between
 * frames): the display's frames are never exactly one interval apart, and a frame that came a
 * hair early must not wait for the next one, or a 60 fps picture on a 60 Hz display would
 * lose frames.
 */
const DRAW_SLACK_MS = 2;

/** The playback the controller drives, which only it changes. */
type OwnedPlayback<S extends ControlledSession, R extends ControlledRenderer> = {
  -readonly [K in keyof ControlledPlayback<S, R>]: ControlledPlayback<S, R>[K];
};

export class PlaybackController<
  S extends ControlledSession = ControlledSession,
  R extends ControlledRenderer = ControlledRenderer,
> {
  /** How often Auto was generated again, and its latest frames (for the tests). */
  readonly autoGenerations: AutoGenerations = { count: 0, frames: [] };
  private readonly config: PlaybackControllerConfig;
  private readonly scheduler: FrameScheduler;
  private playback: OwnedPlayback<S, R> | null = null;
  private speedValue = 1;
  private hudHiddenValue = false;
  /** A drag of the timeline: the time to move to on the next frame, and whether it was playing. */
  private pendingScrub: number | null = null;
  private resumeAfterScrub = false;
  /** Real time of the last input, resize, new renderer or stop of the clock: see `IDLE_AFTER_MS`. */
  private lastActivity: number;
  private wasPlaying = false;
  private animationFrame = 0;
  private running = false;
  /** Paused while the user was away (the window hidden) or the audio output stopped. */
  private pausedAway = false;
  /**
   * The watch for an audio clock that stands still while playing: its last reading, the real
   * time it was first read, and the real time of the last frame. Null when not playing.
   */
  private stallWatch: { contextTime: number; since: number; lastFrame: number } | null = null;
  /** Ends the watch on the audio output. */
  private readonly lifetime = new AbortController();
  private delegate: TransportDelegate | null = null;
  /** The failure effect while it is shown (and after it, until the user moves or plays). */
  private failRun: FailRun | null = null;
  /** Real time the next picture is due, for `previewRate`. */
  private nextDraw = 0;
  private drawn = 0;

  constructor(config: PlaybackControllerConfig) {
    this.config = config;
    this.scheduler = config.scheduler ?? ANIMATION_FRAMES;
    this.lastActivity = this.scheduler.now();
    config.output?.onStopped(() => this.audioStopped(), this.lifetime.signal);
  }

  /** How many pictures have been drawn (for the tests). */
  get framesDrawn(): number {
    return this.drawn;
  }

  get speed(): number {
    return this.speedValue;
  }

  get hudHidden(): boolean {
    return this.hudHiddenValue;
  }

  /** The playback being driven, once loaded: its current session and renderer. */
  get current(): ControlledPlayback<S, R> | null {
    return this.playback;
  }

  get playing(): boolean {
    return this.delegate?.playing() ?? this.playback?.session.playing ?? false;
  }

  /** Starts driving `playback` (loaded); from now on `current` is the one to read. */
  attach(playback: ControlledPlayback<S, R>): void {
    this.playback = { ...playback };
  }

  /** Starts the frame loop. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.animationFrame = this.scheduler.request(() => this.frame());
  }

  /** Stops the frame loop and lets the playback go (the owner releases it). */
  dispose(): void {
    this.endFail();
    this.delegate = null;
    this.lifetime.abort();
    this.running = false;
    this.scheduler.cancel(this.animationFrame);
    this.playback = null;
  }

  /** Hands the commands and the frame loop to `delegate` (the studio's preview), or takes them back (null). */
  setDelegate(delegate: TransportDelegate | null): void {
    if (delegate !== null) this.endFail();
    this.delegate = delegate;
    this.pendingScrub = null;
    this.resumeAfterScrub = false;
    this.wake();
  }

  /** Something may have changed the picture: draw again for a while, even when paused. */
  wake(): void {
    this.lastActivity = this.scheduler.now();
  }

  // ---- Commands ------------------------------------------------------------

  run(action: PlayerAction): void {
    switch (action.type) {
      case 'playPause':
        this.playPause();
        return;
      case 'jump':
      case 'frame':
        this.step(action);
        return;
      case 'speed':
        if (this.delegate !== null) {
          this.config.toast(STUDIO_SPEED_NOTE);
          return;
        }
        this.setSpeed(action.speed);
        this.config.toast(`Speed ${action.speed}×`);
        return;
      case 'toggleHud':
        // The studio's monitor shows the project as it exports; the player's view toggle is not
        // part of it.
        if (this.delegate === null) this.toggleHud();
        return;
      case 'marker':
        this.jumpToMarker(action.direction);
        return;
      case 'back':
        this.config.exit();
        return;
    }
  }

  playPause(): void {
    const playback = this.playback;
    if (!playback) return;
    const { session, range } = playback;
    this.pausedAway = false;
    if (this.delegate !== null) {
      this.delegate.playPause();
      return;
    }
    if (session.playing) {
      this.endFail();
      session.pause();
      return;
    }
    this.runAudio();
    // At the end, or at the fail, play starts over.
    const failed = playback.fail !== undefined && session.time >= playback.fail.time;
    if (failed || session.time >= range.end - 1) {
      this.endFail();
      session.start(this.beginning(playback));
      return;
    }
    if (session.status === 'idle') session.begin();
    else session.resume();
  }

  /**
   * Plays from the beginning: the timeline's start, or past the intro when it is skipped
   * automatically, as if skip had been pressed at once. Moving back into the intro afterwards
   * works as usual (and shows the skip button again).
   */
  playFromStart(): void {
    const playback = this.playback;
    if (!playback) return;
    playback.session.start(this.beginning(playback));
  }

  private beginning(playback: OwnedPlayback<S, R>): number {
    return playbackStart(
      playback.range.start,
      playback.skipTarget,
      this.config.skipIntro?.() ?? false,
    );
  }

  /** Pauses the clock (a completed playback's music too). */
  pause(): void {
    if (this.delegate !== null) {
      this.delegate.pause();
      return;
    }
    this.endFail();
    this.playback?.session.pause();
  }

  /** The window was hidden: a playing playback pauses until the user plays it again. */
  pauseWhileAway(): void {
    if (!this.playing) return;
    this.pause();
    this.pausedAway = true;
  }

  /**
   * The user is back (the window has the focus, or is shown, again). When the playback was
   * paused while they were away, the audio output is started again once, so that play works
   * at once; the playback itself waits for the user.
   */
  cameBack(): void {
    if (!this.pausedAway) return;
    this.pausedAway = false;
    this.runAudio();
  }

  /**
   * The audio output stopped by itself (the system took the device away, say). Its clock
   * stands still, so a playing playback pauses rather than seeming to play frozen.
   */
  private audioStopped(): void {
    if (!this.playing) return;
    this.pause();
    this.pausedAway = true;
    this.config.toast('The audio output stopped. Press play to try again.', 'warning');
  }

  /**
   * The audio clock stands still although the output reads as running: the device stopped
   * answering. A playing playback pauses rather than seeming to play frozen.
   */
  private audioStalled(): void {
    if (!this.playing) return;
    // Play starts the output again for real, although it reads as running.
    this.config.output?.markStalled();
    this.pause();
    this.pausedAway = true;
    this.config.toast('The audio device is not responding. Press play to try again.', 'warning');
  }

  /** Whether the audio clock has stood still for `STALL_AFTER_MS` of frames while playing. */
  private clockStalled(playing: boolean): boolean {
    const output = this.config.output;
    if (!output || !playing) {
      this.stallWatch = null;
      return false;
    }
    const contextTime = output.context.currentTime;
    const now = this.scheduler.now();
    const watch = this.stallWatch;
    if (
      watch === null ||
      !output.running ||
      contextTime !== watch.contextTime ||
      now - watch.lastFrame > STALL_WATCH_GAP_MS
    ) {
      this.stallWatch = { contextTime, since: now, lastFrame: now };
      return false;
    }
    watch.lastFrame = now;
    if (now - watch.since < STALL_AFTER_MS) return false;
    this.stallWatch = null;
    return true;
  }

  /** The clock runs on the audio output: it must run whenever the playback is to play. */
  private runAudio(): void {
    this.config.output?.ensureRunning();
  }

  /** Draws with `renderer` from now on (the WebGL context was restored). */
  replaceRenderer(renderer: R): void {
    const playback = this.playback;
    if (!playback) return;
    this.wake();
    this.endFail();
    playback.renderer = renderer;
    playback.session.setRenderer(renderer);
  }

  step(action: Extract<PlayerAction, { type: 'jump' | 'frame' }>): void {
    const playback = this.playback;
    if (!playback) return;
    if (this.delegate !== null) {
      this.delegate.step(action);
      return;
    }
    if (action.type === 'frame' && this.playing) {
      this.config.toast('Pause first to step frames.');
      return;
    }
    const { session, range } = playback;
    if (session.playing) this.runAudio();
    const from = this.limit(session.time);
    this.endFail();
    session.moveTo(this.limit(stepTarget(from, action, range)));
  }

  /** Pauses and moves to `time` (a click on a marker of the timeline). */
  seekTo(time: number): void {
    if (this.delegate !== null) {
      this.pausedAway = false;
      this.delegate.seekTo(time);
      return;
    }
    this.moveSessionTo(time);
  }

  /** Pauses the session and moves it to `time`, whoever has the commands (the studio keeps it where its playhead is). */
  moveSessionTo(time: number): void {
    const playback = this.playback;
    if (!playback) return;
    this.pausedAway = false;
    this.endFail();
    playback.session.pause();
    playback.session.moveTo(this.limit(clampToTimeline(time, playback.range)));
    this.wake();
  }

  /** Jumps to the next (1) or previous (-1) marker of the kinds the timeline shows, paused. */
  jumpToMarker(direction: 1 | -1): void {
    const playback = this.playback;
    if (!playback) return;
    let found: boolean;
    if (this.delegate !== null) {
      // The studio has its own marker lane (its filter, its video time).
      this.pausedAway = false;
      found = this.delegate.jumpToMarker(direction);
    } else {
      const target = playback.panel.markerJump(playback.session.time, direction);
      found = target !== null;
      if (target !== null) this.seekTo(target);
    }
    if (!found) {
      this.config.toast(
        direction > 0 ? 'No marker after this point.' : 'No marker before this point.',
      );
    }
  }

  setSpeed(speed: number): void {
    this.speedValue = speed;
    this.playback?.session.setPlaybackSpeed(speed);
    this.playback?.panel.setSpeed(speed);
  }

  toggleHud(): void {
    this.hudHiddenValue = !this.hudHiddenValue;
    this.playback?.renderer.setHudShown(!this.hudHiddenValue);
    this.playback?.panel.setHudHidden(this.hudHiddenValue);
  }

  // ---- Dragging the timeline -------------------------------------------------

  scrubStart(): void {
    if (this.delegate !== null) {
      this.delegate.scrubStart();
      return;
    }
    this.endFail();
    this.resumeAfterScrub = this.playing;
    if (this.resumeAfterScrub) this.playback?.session.pause();
  }

  /** Moves to `time` on the next frame (a drag moves faster than frames are drawn). */
  scrub(time: number): void {
    if (this.delegate !== null) this.delegate.scrub(time);
    else this.pendingScrub = time;
  }

  scrubEnd(): void {
    if (this.delegate !== null) {
      this.delegate.scrubEnd();
      return;
    }
    const playback = this.playback;
    if (!playback) return;
    if (this.pendingScrub !== null) {
      playback.session.prepare(this.limit(this.pendingScrub));
      this.pendingScrub = null;
    }
    if (this.resumeAfterScrub) {
      this.runAudio();
      playback.session.begin();
    }
    this.resumeAfterScrub = false;
  }

  // ---- Auto ------------------------------------------------------------------

  /**
   * Plays Auto's new `frames` from where the playback is, as it was (running
   * or not): a fresh session of the same playback.
   */
  playAutoFrames(frames: GameFrame[]): void {
    const playback = this.playback;
    if (!playback) return;
    const old = playback.session;
    const time = old.time;
    const wasPlaying = old.playing;
    old.stop();
    const session = playback.autoSession(frames);
    session.setRenderer(playback.renderer);
    session.setPlaybackSpeed(this.speedValue);
    playback.session = session;
    session.prepare(clampToTimeline(time, playback.range));
    if (wasPlaying) {
      this.runAudio();
      session.begin();
    }
    this.autoGenerations.count++;
    this.autoGenerations.frames = frames;
    this.wake();
  }

  // ---- Frames ----------------------------------------------------------------

  private frame(): void {
    if (!this.running) return;
    this.animationFrame = this.scheduler.request(() => this.frame());
    const playback = this.playback;
    if (!playback) {
      this.config.music.currentTime();
      return;
    }
    const { session, range, panel } = playback;
    if (this.delegate !== null) {
      const shown = this.delegate.frame();
      panel.update(clampToTimeline(shown.time, range), shown.playing, shown.clock);
      return;
    }
    if (this.clockStalled(session.playing)) this.audioStalled();
    const nowPlaying = session.playing;
    if (this.wasPlaying && !nowPlaying) this.wake();
    this.wasPlaying = nowPlaying;
    // Paused and settled: the picture would be the same, so nothing is drawn.
    if (
      !nowPlaying &&
      this.pendingScrub === null &&
      this.scheduler.now() - this.lastActivity > IDLE_AFTER_MS
    ) {
      this.config.music.currentTime();
      return;
    }
    // A drag of the timeline shows its place at once, whatever the rate.
    if (this.pendingScrub === null && !this.drawDue()) return;
    if (this.pendingScrub !== null) {
      session.prepare(this.limit(this.pendingScrub));
      this.pendingScrub = null;
    }
    this.drawn++;
    this.driveFail(playback);
    session.update();
    // The end of the timeline: everything is judged and has faded out.
    if (session.playing && session.time >= range.end) session.pause();
    panel.update(clampToTimeline(this.limit(session.time), range), session.playing);
  }

  /**
   * Whether this frame draws the picture: at the preview rate, one in every so many of the
   * display's frames (60 of 144 Hz's 144, say). The due time moves on by whole intervals so that
   * the rate holds on average, and starts again after a stall (and at the first frame) instead
   * of drawing the missed frames in a burst. The new start is half an interval after now, not a
   * whole one: the frame it starts from may itself be a late one, and a start a whole interval
   * after it would make the frames that follow on time look early and skip them.
   */
  private drawDue(): boolean {
    const rate = this.config.previewRate?.();
    if (rate === undefined) return true;
    const now = this.scheduler.now();
    const interval = 1000 / rate;
    if (now < this.nextDraw - Math.min(DRAW_SLACK_MS, interval / 2)) return false;
    this.nextDraw = now - this.nextDraw > interval ? now + interval / 2 : this.nextDraw + interval;
    return true;
  }

  // ---- The fail ---------------------------------------------------------------

  /** `time` kept to the part of the play that can be played: up to the fail of a replay that failed. */
  private limit(time: number): number {
    const fail = this.playback?.fail;
    return fail === undefined ? time : Math.min(time, fail.time);
  }

  /**
   * Shows the failure effect when the play reaches the fail: from then the play slows to a stop
   * over the effect's length (the same law as the video's, speed falling linearly to 0), the
   * effect sinks and fades the play, and the play is paused at the end of it. The effect stays
   * on the picture until the user moves or plays.
   */
  private driveFail(playback: OwnedPlayback<S, R>): void {
    const { session, renderer, fail } = playback;
    if (fail === undefined) return;
    const { stageLook, frameSize, setOverlay } = renderer;
    if (stageLook === undefined || frameSize === undefined || setOverlay === undefined) return;
    const now = this.scheduler.now();
    if (this.failRun === null) {
      if (!session.playing || session.time < fail.time) return;
      const effect = fail.createEffect();
      renderer.setOverlay?.(effect.display);
      this.failRun = { effect, startedAt: now, stopped: false };
      // The video has no HUD while its failure effect shows: the player has none either.
      renderer.setHudShown(false);
      this.wake();
    }
    const run = this.failRun;
    const progress = Math.min(1, Math.max(0, (now - run.startedAt) / fail.effectMs));
    if (!run.stopped) {
      session.setPlaybackSpeed(this.speedValue * Math.max(FAIL_MIN_SPEED, 1 - progress));
      if (progress >= 1) {
        run.stopped = true;
        // The play stops, the fail sound plays to its own end: the user's pause or move stops it.
        session.pause({ keepSounds: true });
        session.setPlaybackSpeed(this.speedValue);
      }
    }
    run.effect.update(renderer.stageLook!, progress, renderer.frameSize!);
  }

  /** Takes the failure effect off the picture and gives the play its speed back. */
  private endFail(): void {
    const run = this.failRun;
    if (run === null) return;
    this.failRun = null;
    const playback = this.playback;
    playback?.renderer.setOverlay?.(null);
    playback?.renderer.setHudShown(!this.hudHiddenValue);
    run.effect.destroy();
    playback?.session.setPlaybackSpeed(this.speedValue);
    this.wake();
  }
}
