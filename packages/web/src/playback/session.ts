/**
 * One loaded playback of a fixed frame sequence (Auto's, or a replay's): the
 * engine, the frames, the music clock, the hit sounds and the renderer,
 * driven once per animation frame.
 *
 * Every animation frame reads the music clock, feeds the engine the frames
 * that are due by then, lets the engine process everything up to that time
 * and draws.
 * The engine's events update the per-object play state the renderer draws
 * from.
 *
 * The sounds do not wait for the animation frame that reaches them: the
 * frames are fixed, so every sound of the playback is known in advance, and each is
 * scheduled on the audio clock a little ahead, at the exact moment the music
 * reaches its time. Whatever changes that moment (a pause, a move, a speed
 * change) cancels the sounds that have not played yet; they are scheduled
 * again from the new state.
 *
 * Moving to another time starts a fresh attempt held there: a new engine is
 * brought up to the target at once, without a sound, by the same frames, so
 * everything before it is played exactly as it would have been.
 */

import {
  buildPackPlayData,
  countdownSections,
  framesWithUpdates,
  hasMod,
  LazyPackPlay,
  performanceTrackSources,
  leaderboardPlaceSource,
  PackBeatmap,
  NO_KEYS,
  musicPitch,
  partitionPoint,
  recordKeys,
  recordPlay,
} from '@ord/core';
import type {
  CountdownSection,
  FrameIterator,
  FrameSequence,
  Game,
  GameEvent,
  GameFrame,
  KeyFrame,
  PlayRecord,
  ProcessedBeatmap,
  WidgetSources,
} from '@ord/core';
import type { HitSoundPlayer } from '../audio/hitsound-player.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import type { SoundHandle } from '../audio/sample-bank.ts';
import type { GameRenderer } from '../render/renderer.ts';
import type { CursorState, HudState, RenderFrame, RenderNotification } from '../render/types.ts';
import { countdownAt } from './countdown.ts';
import { flashlightAt, flashlightTimeline } from './flashlight.ts';
import { applyHudRecords, createHudRecords } from './hud-records.ts';
import type { HudRecords } from './hud-records.ts';
import type { FlashlightTimeline } from './flashlight.ts';
import { PlayStates } from './play-states.ts';
import { songProgressAt, songProgressBounds } from './song-progress.ts';
import type { SongProgressBounds } from './song-progress.ts';
import { playSoundAction, soundTimeline, spinnerSpinRate } from './sounds.ts';
import type { TimedSound } from './sounds.ts';
import { leaderboardHistorySource } from '../render/pack/leaderboard-history.ts';
import { applyWidgetFrame } from './widget-sources.ts';
import { WidgetFeed } from './widget-sources.ts';

/**
 * A sound this much older than the clock (in beatmap ms) when its turn comes
 * is not played: the frame came too late for it to mean anything (a long
 * hitch of the page).
 */
export const STALE_SOUND_MS = 250;

/** The song's slow-down in a failure goes in steps of this fraction of its speed, and not below `MIN_SONG_FACTOR`. */
const SONG_SPEED_STEP = 1 / 32;
const MIN_SONG_FACTOR = 1 / 32;

/**
 * How far ahead of the clock sounds are scheduled, in real ms. Longer than a
 * frame, so that a sound is on the audio clock before its time comes even
 * when a frame is late; short, so that little is cancelled and scheduled
 * again on a pause or a speed change.
 */
export const SOUND_LOOKAHEAD_MS = 100;

/**
 * How long (beatmap ms) after its time a sound that was reached is still kept to be stopped on a
 * pause or a move: the hit sounds and skin sounds of a play are short. The fail sound is kept
 * until it is stopped, since a skin's can be a whole piece of music.
 */
const RINGING_MS = 15_000;

/** A sound that was scheduled, and the time it belongs to. */
interface ScheduledSound {
  readonly time: number;
  readonly handle: SoundHandle;
  /** Kept until stopped, however old (the fail sound). */
  readonly long: boolean;
}

export type SessionStatus = 'idle' | 'running' | 'paused' | 'completed';

/** What the session needs of the renderer. */
export type SessionRenderer = Pick<GameRenderer, 'render' | 'reset'>;

/** What the session needs of the music player. */
export type SessionMusic = Pick<
  MusicPlayer,
  'currentTime' | 'contextTimeAt' | 'pause' | 'resume' | 'seek' | 'setRate' | 'isPlaying'
> &
  /** Only a music that is heard has a mix (the export's clock makes no sound). */
  Partial<Pick<MusicPlayer, 'setMix' | 'glideRate' | 'crossfadeRate'>>;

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

/**
 * The hit sounds a moment is heard with (see `SessionOptions.hitSoundsAt`): the player that plays
 * them, and whether the spin sound of that skin rises in pitch (the skin's `SpinnerFrequencyModulate`).
 */
export interface ChosenHitSounds {
  readonly player: SessionHitSounds;
  /**
   * What the video's mix makes of the sounds heard now (set by whoever chose them each time it
   * is asked): times the player's own volume. Absent: the sounds' own.
   */
  readonly level?: Readonly<{ hit: number; effect: number }>;
  readonly spinnerFrequencyModulate: boolean;
}

/** What `SessionOptions.hitSoundsAt` says of a moment the project has no game sound at: nothing plays. */
export const NO_HIT_SOUNDS = 'none';

export interface SessionOptions {
  beatmap: ProcessedBeatmap;
  /**
   * Every recorded frame of the play (Auto's, or a replay's), in time order
   * (beatmap time). The session plays them with the updates the rules make
   * between them (`framesWithUpdates`).
   */
  frames: readonly GameFrame[];
  /**
   * The keys the key overlay shows, in time order: a replay's recorded keys,
   * or the frames' own (see `keyOverlayFrames`, `autoKeyFrames`).
   */
  keyFrames: readonly KeyFrame[];
  /**
   * Makes a fresh engine for the beatmap, with the rules and the mods of the
   * play; called once per attempt and once to work out the sounds and the
   * HUD's records. The engine's clock rate (DT, HT and their speed setting)
   * is the playback's.
   */
  createGame(): Game;
  /** Where the playback starts from the beginning: the start of the song progress pie's intro. */
  introStart: number;
  renderer: SessionRenderer;
  music: SessionMusic;
  hitSounds: SessionHitSounds;
  /**
   * The hit sounds of beatmap time `time` when each moment is heard as the project says (its game
   * sound clips: their skins, and where they are cut out, disabled or muted): `part` is `fail`
   * for the failsound. `NO_HIT_SOUNDS` where the project has no game sound: no hit sound, loop,
   * combo break or failsound plays there. Null, or a function that returns null, plays with
   * `hitSounds` (there is no project).
   */
  hitSoundsAt?(time: number, part: 'play' | 'fail'): ChosenHitSounds | typeof NO_HIT_SOUNDS | null;
  /**
   * The gain the video's mix gives the song at beatmap time `time` (0 where it is silent: the song
   * is the clock all the same); null, or a function that returns null, leaves the song as it is.
   */
  musicLevelAt?(time: number): number | null;
  /**
   * How fast the song runs at beatmap time `time` relative to its own speed (1 normally; falls to
   * 0 in the video's classic failure effect, speed and pitch together); null, or a function that
   * returns null, leaves it. The clock follows the song.
   */
  songSpeedAt?(time: number): number | null;
  /**
   * The skin's `SpinnerFrequencyModulate`: whether the spin sound rises in
   * pitch as the spinner fills up. True when absent, as in stable.
   */
  spinnerFrequencyModulate?: boolean;
  /**
   * What the information widgets are drawn from, once it is loaded (see `loadWidgetSources`,
   * which needs this session's `events`); without it they show nothing.
   */
  widgets?: Readonly<Pick<WidgetFeed, 'sources'>>;
  /** Called once per attempt when every object has been judged or the player failed. */
  onComplete?(): void;
  /**
   * The preview's audio offset on this computer, in real ms, read every frame: positive plays
   * the audio later than the picture. The picture and the judging run this far ahead of the
   * music clock (behind it when negative); the hit sounds stay on the music. 0 when absent.
   */
  audioOffsetMs?(): number;
}

export class PlaybackSession {
  private readonly options: SessionOptions;
  private readonly beatmap: ProcessedBeatmap;
  /** What the engine plays: the frames and the updates between them, in beatmap time. */
  private readonly played: FrameSequence;
  /** The rest of `played` to feed the engine in this attempt. */
  private upcoming: FrameIterator;
  /** Beatmap ms per real ms at normal playback speed: the mods' clock rate. */
  private readonly modsRate: number;
  /** Factor the mods apply to the music's pitch (Nightcore's 1.5, say); the playback speed keeps it. */
  private readonly modsPitch: number;
  private engine: Game;
  private states: PlayStates;
  private current: SessionStatus = 'idle';
  /**
   * The attempt was moved past its end (the last judgement or a fail): it
   * completes as soon as it begins.
   */
  private completedEarly = false;
  private readonly notifications: RenderNotification[] = [];
  private readonly frame: RenderFrame;
  /** The beatmap time the HUD's values were last worked out for (null before the first frame). */
  private hudDrawnTime: number | null = null;
  private spinLoop: SoundHandle | null = null;
  /** Whether the spin sound that is looping rises in pitch (the skin it was started with). */
  private spinModulates = true;
  /** The player whose slide sound is looping, so that it is stopped by the one that started it. */
  private slidePlayer: SessionHitSounds | null = null;
  /** Every sound of the playback, in time order. */
  private readonly sounds: readonly TimedSound[];
  /** The next sound of `sounds` to schedule. */
  private soundIndex = 0;
  /** Scheduled sounds whose time the clock may not have reached yet, in time order. */
  private scheduled: ScheduledSound[] = [];
  /** Sounds the clock has reached: playing, or over by now. A pause or a move stops them. */
  private ringing: ScheduledSound[] = [];
  private renderer: SessionRenderer;
  /** Where a countdown shows; set by `prepare`. */
  private countdowns: readonly CountdownSection[] = [];
  private readonly progressBounds: SongProgressBounds;
  /** Playback speed on top of the mods' clock rate (1 = normal). */
  private speed = 1;
  /** Where the Flashlight mod's light is over the playback; null without the mod. */
  private readonly flashlight: FlashlightTimeline | null;
  /** What the HUD widgets show over the playback. */
  private readonly records: HudRecords;
  /** Every event of the whole play, in the order the engine reported them. */
  private readonly playEvents: readonly GameEvent[];
  /** The engine of that run, at its end (or at the fail). */
  private readonly playResult: Game;

  constructor(options: SessionOptions) {
    this.options = options;
    this.renderer = options.renderer;
    this.beatmap = options.beatmap;
    // One run of the whole play gives the sounds, the light and the HUD's records.
    const recordingGame = options.createGame();
    this.played = framesWithUpdates(options.frames, recordingGame.rules.updates);
    this.upcoming = this.played[Symbol.iterator]();
    const { events, record } = recordPlay(recordingGame, this.played);
    this.playEvents = events;
    this.playResult = recordingGame;
    this.sounds = soundTimeline(events, this.beatmap);
    this.records = createHudRecords(record, recordKeys(options.keyFrames, this.beatmap, record));
    this.engine = options.createGame();
    this.flashlight = hasMod(this.engine.mods, 'FL')
      ? flashlightTimeline(this.beatmap, options.frames, events, {
          interpolated: this.engine.rules.updates.kind === 'display',
        })
      : null;
    this.modsRate = this.engine.clockRate;
    this.modsPitch = musicPitch(this.engine.mods);
    this.states = new PlayStates(this.beatmap, this.engine.rules.client);
    const packBeatmap = new PackBeatmap(this.beatmap);
    this.frame = {
      time: 0,
      cursor: null,
      hud: {
        score: 0,
        combo: 0,
        accuracy: 1,
        client: this.engine.rules.client,
        health: 1,
        showSkip: false,
        countdown: null,
        songProgress: null,
        keys: { labels: this.records.keys.labels, ...NO_KEYS },
        keyHistory: { presses: this.records.keys.presses, clockRate: this.records.play.clockRate },
        packPlay: new LazyPackPlay(() =>
          buildPackPlayData({
            record,
            keys: this.records.keys,
            beatmap: packBeatmap,
            events,
            lists: {
              'leaderboard.rows': leaderboardHistorySource(() => this.widgetSources, record),
            },
            tracks: performanceTrackSources(() => this.widgetSources),
            places: leaderboardPlaceSource(record),
          }),
        ),
        packBeatmap,
        hitError: { unstableRate: null, marks: [], average: 0 },
        judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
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

  /** The result of the whole play: its engine at the end, or at the fail. */
  get result(): Game {
    return this.playResult;
  }

  /** What the information widgets are drawn from; null until it is loaded. */
  get widgetSources(): WidgetSources | null {
    return this.options.widgets?.sources ?? null;
  }

  /** Where the widgets' sources come from, with what the website told of the play. */
  get widgetFeed(): Readonly<WidgetFeed> | null {
    const feed = this.options.widgets;
    return feed instanceof WidgetFeed ? feed : null;
  }

  /** What the whole play scored, moment by moment (worked out once, when the session was made). */
  get record(): PlayRecord {
    return this.records.play;
  }

  /** Every event of the whole play (worked out once, when the session was made), in order. */
  get events(): readonly GameEvent[] {
    return this.playEvents;
  }

  /** What the HUD shows, as of the last drawn frame. */
  get hud(): Readonly<HudState> {
    return this.frame.hud;
  }

  /** The beatmap time of the frame whose values the HUD shows; null before the first frame. */
  get hudTime(): number | null {
    return this.hudDrawnTime;
  }

  /** Whether the clock runs (also after everything is judged, while the music plays on). */
  get playing(): boolean {
    return this.options.music.isPlaying;
  }

  /** The beatmap time the music clock is at. */
  get time(): number {
    return this.options.music.currentTime();
  }

  /**
   * The playback speed (1 = normal); it multiplies the mods' clock rate and
   * leaves the music's pitch as the mods have it.
   */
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

  /** The fraction of its speed the song runs at now (see `songSpeedAt`), in steps of `SONG_SPEED_STEP`. */
  private songFactor = 1;

  /**
   * Slows the song as the video's failure does. While the song plays as it is (no time stretch)
   * its rate glides with the factor, with no restart; a stretched song (a mod that keeps the
   * pitch) can only be restarted, so it goes in steps. At the end of the wind-down the song is
   * silent (its gain is 0) and holds its floor speed.
   */
  private followSongSpeed(now: number): void {
    const wanted = this.options.songSpeedAt?.(now) ?? 1;
    const { music } = this.options;
    const glided = Math.max(MIN_SONG_FACTOR, wanted);
    if (glided === this.songFactor) return;
    if (music.glideRate?.(this.rate * glided) === true) {
      this.songFactor = glided;
      return;
    }
    const stepped = Math.max(
      MIN_SONG_FACTOR,
      Math.round(wanted / SONG_SPEED_STEP) * SONG_SPEED_STEP,
    );
    if (stepped === this.songFactor) return;
    this.songFactor = stepped;
    // A stepped change is crossfaded: a restart would stop the song hard and leave a gap.
    if (music.crossfadeRate === undefined)
      music.setRate(this.rate * stepped, this.modsPitch * stepped);
    else music.crossfadeRate(this.rate * stepped, this.modsPitch * stepped);
  }

  private applyRate(): void {
    const { music } = this.options;
    this.songFactor = 1;
    music.setRate(this.rate, this.modsPitch);
    // The sounds ahead were scheduled for the old rate.
    if (music.isPlaying) this.cancelSoundsAfter(music.currentTime());
  }

  /**
   * Sets up a fresh attempt held at `time`: a new engine brought up to that
   * time by the frames (silently), blank state before that, the clock
   * stopped there. Nothing of an earlier attempt survives.
   */
  prepare(time: number): void {
    const { music } = this.options;
    this.stopLoops();
    this.cancelSoundsAfter(Number.NEGATIVE_INFINITY);
    this.stopRinging();
    music.pause();
    music.seek(time);
    this.engine = this.options.createGame();
    this.states = new PlayStates(this.beatmap, this.engine.rules.client);
    this.frame.objects = this.states.objects;
    // From the start of the playback rather than from `time`: the intro's
    // countdown reads the same wherever the playback is moved to.
    this.countdowns = countdownSections(this.beatmap, this.options.introStart, this.modsRate);
    this.upcoming = this.played[Symbol.iterator]();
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

  /**
   * Pauses the clock and stops the sounds that ring. With `keepSounds` they play on (the player's
   * failure effect pauses the play at its end, and the fail sound plays to its own end; a pause
   * or a move of the user stops it). Returns false when it was not running.
   */
  pause(options: { keepSounds?: boolean } = {}): boolean {
    const { music } = this.options;
    const keep = options.keepSounds === true;
    if (this.current !== 'running') {
      // Completed, only the music and the last animations run on. Music that
      // runs while the session is idle or paused (a start that failed
      // halfway) is stopped all the same.
      if (!music.isPlaying) {
        // Nothing runs, but a long sound (a fail sound) may still ring.
        if (!keep) this.stopRinging();
        return false;
      }
      this.holdMusic(keep);
      return true;
    }
    // Everything up to the pause still happens, with its sounds.
    const now = music.currentTime();
    this.process(this.shownTime(now));
    this.scheduleSounds(now);
    // The last object was judged just now: pause as a completed playback.
    if (this.current !== 'running') return this.pause(options);
    this.holdMusic(keep);
    this.stopLoops();
    this.current = 'paused';
    return true;
  }

  /** Pauses the music and cancels the sounds after the time it holds at (and those that ring, unless `keep`). */
  private holdMusic(keep = false): void {
    const { music } = this.options;
    music.pause();
    this.cancelSoundsAfter(music.currentTime());
    if (!keep) this.stopRinging();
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
    const shown = this.shownTime(now);
    if (this.current === 'running' || this.current === 'completed') this.process(shown);
    if (music.isPlaying) this.scheduleSounds(now);
    music.setMix?.(this.options.musicLevelAt?.(now) ?? 1);
    this.followSongSpeed(now);
    this.draw(shown);
  }

  /**
   * One animation frame that only brings the state up to date, for the frames an export goes
   * through without drawing them: what `update` does for the engine (the frames fed and the
   * spinners synced, as every frame does) and the frame's time, cursor and notifications for the
   * renderer. The spinner sync is kept for parity with `update`; nothing that is drawn later
   * depends on it today, because the engine reports a spinner's clearing in the same step as the
   * event that latches it. It leaves out everything that is only for the picture or the ear: the
   * HUD's values, the countdown and progress, the flashlight, the sounds and loops. Each of
   * those is worked out from the engine's state and the time alone, so the next `update` shows
   * the same as if every frame before it had been one.
   */
  advance(): void {
    const shown = this.shownTime(this.options.music.currentTime());
    if (this.current === 'running' || this.current === 'completed') this.process(shown);
    this.states.syncSpinners(this.engine.objects);
    this.frame.time = shown;
    this.frame.cursor = this.cursorNow();
    this.renderer.render(this.frame);
    this.notifications.length = 0;
  }

  /** The beatmap time the picture shows when the music clock is at `now` (the audio offset). */
  private shownTime(now: number): number {
    const offset = this.options.audioOffsetMs?.() ?? 0;
    return offset === 0 ? now : now + offset * this.rate;
  }

  /** Brings the fresh engine up to `target` with the frames, without a sound. */
  private catchUp(target: number): void {
    const events: GameEvent[] = [];
    // Up to and with the target, as an animation frame at that time would have it.
    this.feedFrames(target, events);
    for (const event of this.engine.advance(target)) events.push(event);
    for (const event of events) {
      this.states.apply(event);
      if (event.type === 'completed' || event.type === 'failed') this.completedEarly = true;
    }
  }

  /** Brings the engine up to `now`: the frames due by then, then everything that happens by itself. */
  private process(now: number): void {
    const events: GameEvent[] = [];
    this.feedFrames(now, events);
    for (const event of this.engine.advance(now)) events.push(event);
    this.handle(events);
  }

  /** Feeds the engine the frames up to and with `time`; after the last one, says so. */
  private feedFrames(time: number, events: GameEvent[]): void {
    const { engine, upcoming } = this;
    for (
      let next = upcoming.peekTime();
      next !== null && next <= time;
      next = upcoming.peekTime()
    ) {
      const frame = upcoming.next();
      // Never done: `peekTime` said a frame follows. The check tells the type so.
      if (frame.done) break;
      for (const event of engine.applyFrame(frame.value)) events.push(event);
    }
    if (upcoming.peekTime() === null) {
      for (const event of engine.endInput()) events.push(event);
    }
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
      } else if (event.type === 'completed' || event.type === 'failed') {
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
    // Sounds the clock has reached are playing or over: not to be cancelled by a rate change,
    // but stopped by a pause or a move.
    let played = 0;
    while (played < this.scheduled.length && this.scheduled[played]!.time <= now) played++;
    if (played > 0) this.ringing.push(...this.scheduled.splice(0, played));
    this.ringing = this.ringing.filter((sound) => sound.long || now - sound.time < RINGING_MS);

    const horizon = now + SOUND_LOOKAHEAD_MS * this.rate;
    const sounds = this.sounds;
    while (this.soundIndex < sounds.length && sounds[this.soundIndex]!.time <= horizon) {
      const sound = sounds[this.soundIndex++]!;
      if (now - sound.time > STALE_SOUND_MS) continue;
      const when = music.contextTimeAt(sound.time) ?? undefined;
      const failing = sound.action.type === 'skin' && sound.action.name === 'failsound';
      const chosen = this.options.hitSoundsAt?.(sound.time, failing ? 'fail' : 'play') ?? null;
      if (chosen === NO_HIT_SOUNDS) continue;
      const player = chosen?.player ?? hitSounds;
      const handle = playSoundAction(player, sound.action, when, chosen?.level ?? null);
      this.scheduled.push({
        time: sound.time,
        handle,
        long: sound.action.type === 'skin' && sound.action.name === 'failsound',
      });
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

  /** Stops every sound the clock has reached that may still be playing. */
  private stopRinging(): void {
    for (const sound of this.ringing) sound.handle.stop();
    this.ringing = [];
  }

  /** Index of the first sound later than `time` (`sounds.length` when none is). */
  private firstSoundAfter(time: number): number {
    const sounds = this.sounds;
    return partitionPoint(sounds.length, (index) => sounds[index]!.time <= time);
  }

  /**
   * Every object is judged, or the player failed: nothing is judged any
   * more. The music runs on so that the last animations play out.
   */
  private complete(): void {
    if (this.current === 'completed') return;
    this.stopLoops();
    this.current = 'completed';
    this.options.onComplete?.();
  }

  /** Keeps the looping sounds in step with what is being tracked and spun. */
  private updateLoops(now: number): void {
    const heard = this.options.hitSoundsAt?.(now, 'play') ?? null;
    // Where the project has no game sound the loops do not play, and a loop that is on stops.
    const silent = heard === NO_HIT_SOUNDS;
    const chosen = silent ? null : heard;
    const hitSounds = chosen?.player ?? this.options.hitSounds;
    const sliding = this.states.slidingSlider;
    const slider = sliding === null ? undefined : this.beatmap.hitObjects[sliding];
    // Asked for on every frame of tracking: the player starts it once its samples are there.
    if (slider && !silent) {
      // A slide that goes on into a moment heard with another player is stopped where it started.
      if (this.slidePlayer !== null && this.slidePlayer !== hitSounds) {
        this.slidePlayer.stopSliderSlide();
      }
      this.slidePlayer = hitSounds;
      hitSounds.startSliderSlide(slider.hitSound, chosen?.level?.hit);
    } else this.stopSlide();

    const spinning = silent ? null : this.states.spinningSpinner(this.engine.objects, now);
    if (spinning !== null && this.spinLoop === null) {
      this.spinLoop = hitSounds.loopSkinSound('spinnerspin', chosen?.level?.effect);
      this.spinModulates =
        chosen?.spinnerFrequencyModulate ?? this.options.spinnerFrequencyModulate !== false;
    } else if (spinning === null && this.spinLoop !== null) {
      this.spinLoop.stop();
      this.spinLoop = null;
    }
    const state = spinning === null ? undefined : this.engine.objects[spinning];
    // The level of the mix at this moment, as the export applies it over the whole loop.
    if (this.spinLoop !== null) this.spinLoop.setVolume(chosen?.level?.effect ?? 1);
    if (this.spinLoop !== null && state?.kind === 'spinner') {
      this.spinLoop.setRate(this.spinModulates ? spinnerSpinRate(state) : 1);
    }
  }

  /** Stops the slide sound, wherever it was started. */
  private stopSlide(): void {
    (this.slidePlayer ?? this.options.hitSounds).stopSliderSlide();
    this.slidePlayer = null;
  }

  private stopLoops(): void {
    this.stopSlide();
    this.spinLoop?.stop();
    this.spinLoop = null;
  }

  private cursorNow(): CursorState {
    const { cursor, held } = this.engine;
    return { x: cursor.x, y: cursor.y, pressed: this.current !== 'completed' && held };
  }

  private draw(now: number): void {
    const engine = this.engine;
    if (this.current === 'running') this.updateLoops(now);
    this.states.syncSpinners(engine.objects);

    const frame = this.frame;
    const hud = frame.hud;
    frame.time = now;
    this.hudDrawnTime = now;
    hud.score = engine.score;
    hud.combo = engine.combo;
    hud.maxCombo = engine.maxCombo;
    hud.accuracy = engine.accuracy;
    hud.health = engine.health;
    hud.showSkip = this.current !== 'completed' && engine.canSkip(now);
    hud.countdown =
      this.current === 'completed' ? null : countdownAt(this.countdowns, now, this.modsRate);
    hud.songProgress = songProgressAt(this.progressBounds, now);
    applyHudRecords(this.records, now, hud);
    applyWidgetFrame(
      this.options.widgets,
      {
        score: hud.score,
        accuracy: hud.accuracy,
        combo: hud.combo,
        maxCombo: engine.maxCombo,
        misses: hud.judgements.countMiss,
        health: hud.health,
        grade: engine.grade,
      },
      now,
      hud,
    );
    // The cursor shows whatever the clock does: paused, it stands where it is.
    frame.cursor = this.cursorNow();
    frame.flashlight = this.flashlight === null ? null : flashlightAt(this.flashlight, now);
    this.renderer.render(frame);
    this.notifications.length = 0;
  }
}
