/**
 * Sets up a playback: the data, the renderer, the samples, the music and the
 * session playing Auto's inputs or a replay's frames, everything the
 * playback screen drives once it is loaded.
 */

import {
  assistedFrames,
  autoKeyFrames,
  beatmapEndTime,
  createGame,
  hasMod,
  keyOverlayFrames,
  replayFrames,
  resolveComboColours,
} from '@ord/core';
import type {
  AppliedMod,
  CardPlaceJudge,
  Game,
  GameFrame,
  KeptWebsite,
  KeyFrame,
  NormalizedAutoCursor,
  ProcessedBeatmap,
  Replay,
  ReplayInfo,
  RuleSet,
} from '@ord/core';
import { HitSoundPlayer } from '../audio/hitsound-player.ts';
import type { PlaybackPrefs } from '../prefs/export-prefs.ts';
import { createSampleSources } from '../audio/hitsounds.ts';
import { loadSong } from '../audio/long-song.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import { SampleBank } from '../audio/sample-bank.ts';
import { fadesEarly } from '../render/anim/circle.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { GameRenderer } from '../render/renderer.ts';
import type { FrameSize } from '../render/layout.ts';
import type { VideoLook } from '../render/types.ts';
import type { TimelineRange } from './timeline-range.ts';
import { autoFrames } from './auto-frames.ts';
import { autoRules } from './auto-play.ts';
import { playedBeatmapColours, playedSampleFolder } from './beatmap-overrides.ts';
import { PlayLoadError, loadPlayData } from './load.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { loadReplay, replayNotices, replayRules } from './replay-source.ts';
import type { ReplayNotice } from './replay-source.ts';
import { PlaybackSession } from './session.ts';
import type { SessionOptions } from './session.ts';
import { playStartTime } from './start-time.ts';
import { feedWidgets } from './feed-widgets.ts';
import { WidgetFeed } from './widget-sources.ts';
import type { ProjectBoards } from './project-boards.ts';
import type { CardPlacesData } from './widget-sources.ts';

/** What a playback has of its play to judge whether the cards draw its place (`RendererSettings.cardPlaces`). */
export interface CardPlacesInput extends CardPlacesData {
  readonly play: Pick<PlayParts, 'data' | 'rules' | 'replay'>;
  /** The result of the whole play (the engine at its end, or at the fail). */
  readonly result: Game;
}

/** How a playback's renderer is made. */
export interface RendererSettings {
  /** The element the renderer's canvas goes into. */
  readonly stage: HTMLElement;
  readonly showHit300: boolean;
  /** The frame everything is laid out in: the reference frame of the video's shape. */
  frame(): FrameSize;
  /**
   * The Playback settings right now: background dim, cursor size, the preview's audio offset,
   * and whether the beatmap's hit sounds and colours are ignored.
   */
  look(): PlaybackPrefs;
  /** The video's look (the theme, the looks of its element clips) right now. */
  video(): VideoLook;
  /**
   * The boards of the website the video and the thumbnail ask for right now; those of the cards
   * `drawsPlace` says draw no place left out.
   */
  boards(drawsPlace?: CardPlaceJudge): ProjectBoards;
  /**
   * Works out whether a card draws the play's place, from what the playback has of the play
   * (`WidgetPlay.cardPlaces`): the boards of the cards that draw none are not asked for. Without
   * it every card's is.
   */
  cardPlaces?(play: CardPlacesInput): CardPlaceJudge | undefined;
  /** The website's data the project keeps; undefined where it follows the website. */
  kept?(): KeptWebsite | undefined;
  /** Whether the "hide UI" toggle is on right now. */
  hudHidden(): boolean;
}

/** Creates a renderer for the playback of `data` by `rules` (and their mods). */
export async function createPlaybackRenderer(
  data: PlayData,
  rules: RuleSet,
  settings: RendererSettings,
): Promise<GameRenderer> {
  const look = settings.look();
  const colours = playedBeatmapColours(data.parsed.colours, look);
  const renderer = await GameRenderer.create({
    container: settings.stage,
    frame: settings.frame(),
    beatmap: data.beatmap,
    hitWindows: rules.hitWindows(data.beatmap.difficulty),
    skin: data.skin,
    comboColours: resolveComboColours(colours.combo, data.skin.ini.colours.combo),
    sliderBorder: colours.sliderBorder,
    sliderTrackOverride: colours.sliderTrackOverride,
    backgroundUrl: data.backgroundUrl,
    options: {
      hidden: hasMod(rules.mods, 'HD'),
      classicFade: fadesEarly(rules),
      fadeMissedTicks: rules.client === 'lazer',
      backgroundDim: look.backgroundDim / 100,
      cursorSize: look.cursorSize,
      automaticCursorSize: look.automaticCursorSize,
      hideHit300: !settings.showHit300,
    },
    video: settings.video(),
  });
  // The "hide UI" toggle hides the whole HUD; the judgements and the cursor stay.
  renderer.setHudShown(!settings.hudHidden());
  return renderer;
}

/** Where a play starts (`playStartTime`) and the span of its timeline. */
export function playRange(
  data: PlayData,
  rules: RuleSet,
): { readonly startTime: number; readonly range: TimelineRange } {
  const startTime = playStartTime(data.beatmap, data.parsed.general.audioLeadIn);
  const range: TimelineRange = {
    start: startTime,
    end: Math.max(startTime + 1, beatmapEndTime(data.beatmap, rules) + 1000),
  };
  return { startTime, range };
}

/**
 * The frames a play feeds the engine and the keys its key overlay shows: the replay's with its
 * assist mods' inputs, or Auto's with its cursor `played.auto`.
 */
export function playFrames(
  beatmap: ProcessedBeatmap,
  played: { readonly replay: Replay } | { readonly auto: NormalizedAutoCursor },
  rules: RuleSet,
  showAssistClicks: boolean,
): { readonly frames: GameFrame[]; readonly keyFrames: KeyFrame[] } {
  if (!('replay' in played)) {
    const frames = autoFrames(beatmap, played.auto, rules.mods);
    return { frames, keyFrames: autoKeyFrames(frames) };
  }
  const { replay } = played;
  const frames = assistedFrames(
    replayFrames(replay, beatmap.timeOffset),
    beatmap,
    rules,
    replay.client,
  );
  const keyFrames = keyOverlayFrames(replay, frames, {
    timeOffset: beatmap.timeOffset,
    showAssistClicks,
  });
  return { frames, keyFrames };
}

/** A loaded play, as `createPlaySession` takes it. */
export interface PlayParts {
  readonly data: PlayData;
  readonly rules: RuleSet;
  readonly replay: Replay | null;
  readonly frames: readonly GameFrame[];
  readonly keyFrames: readonly KeyFrame[];
  /** The play's `introStart` (`playStartTime`). */
  readonly startTime: number;
}

/**
 * A fresh engine of `play`, before its first frame: a replay's cursor starts where its first
 * frame is, Auto's at the centre.
 */
export function createPlayGame(
  play: Pick<PlayParts, 'data' | 'rules' | 'replay' | 'frames'>,
): Game {
  const first = play.replay === null ? undefined : play.frames[0]?.position;
  return createGame(play.data.beatmap, { rules: play.rules, ...(first ? { cursor: first } : {}) });
}

/** A session of `play` drawn by `parts.renderer`, on `parts.music`'s clock. */
export function createPlaySession(
  play: PlayParts,
  parts: Pick<
    SessionOptions,
    | 'renderer'
    | 'music'
    | 'hitSounds'
    | 'hitSoundsAt'
    | 'musicLevelAt'
    | 'songSpeedAt'
    | 'widgets'
    | 'audioOffsetMs'
    | 'onComplete'
  >,
): PlaybackSession {
  const { data, frames } = play;
  return new PlaybackSession({
    ...parts,
    beatmap: data.beatmap,
    frames,
    keyFrames: play.keyFrames,
    createGame: () => createPlayGame(play),
    introStart: play.startTime,
    spinnerFrequencyModulate: data.skin.ini.general.spinnerFrequencyModulate,
  });
}

export interface PlaybackSetupOptions {
  readonly target: PlayTarget;
  /** The replay to play; null plays Auto. */
  readonly replay: ReplayInfo | null;
  /** Auto's cursor (when Auto plays). */
  readonly auto: NormalizedAutoCursor;
  /** The mods Auto plays with (normalized as the prefs keep them). */
  readonly autoMods: readonly AppliedMod[];
  /** Playback speed to start with. */
  readonly speed: number;
  /**
   * The key overlay's option: whether it shows the clicks stable's Relax
   * makes (which its replays do not record). Default: off, as the game
   * shows no keys then.
   */
  readonly showAssistClicks?: boolean;
  readonly renderer: RendererSettings;
  /** The audio graph of the page, and the music player (the clock) the session runs on. */
  readonly audio: AudioContext;
  readonly master: AudioNode;
  readonly music: MusicPlayer;
  /** Told what the user should know of the online data (a leaderboard that lists less than it should). */
  readonly notice?: (message: string) => void;
  /** Told of a song so long that it takes much memory. */
  readonly songNotice?: (message: string) => void;
  /** Whether the studio is opened with the playback: it takes memory of its own for the song. */
  readonly opensStudio?: boolean;
}

export interface PlaybackSetup {
  readonly data: PlayData;
  /** The replay played; null for Auto. */
  readonly replay: Replay | null;
  /**
   * When the play was played, ms since 1970: the replay's own date, or for Auto when its playback
   * was loaded. One date for the playback's text, its thumbnail and its videos.
   */
  readonly playedAt: number;
  /** The rules the play is judged by, made for its mods. */
  readonly rules: RuleSet;
  /** What the user should know about the judgement of the replay; empty for Auto. */
  readonly notices: readonly ReplayNotice[];
  readonly renderer: GameRenderer;
  readonly bank: SampleBank;
  /** The player of the playback's own hit sounds: the loaded skin with the beatmap folder's samples. */
  readonly hitSounds: HitSoundPlayer;
  /**
   * Has the sessions of this playback (those made so far and later) hear each moment with the hit
   * sounds `choose` says (see `SessionOptions.hitSoundsAt`) and the song at the level
   * `musicLevel` says (`SessionOptions.musicLevelAt`); null goes back to the playback's own.
   */
  routeHitSounds(
    choose: SessionOptions['hitSoundsAt'] | null,
    musicLevel?: SessionOptions['musicLevelAt'] | null,
    songSpeed?: SessionOptions['songSpeedAt'] | null,
  ): void;
  readonly session: PlaybackSession;
  /** A new session of the same playback that plays Auto's `frames` (Auto regenerated). */
  autoSession(frames: GameFrame[]): PlaybackSession;
  /** What the sessions of the playback are made from now (Auto's frames change when it is regenerated). */
  parts(): PlayParts;
  readonly range: TimelineRange;
  /** The length of the song, ms; null when the set has no audio. */
  readonly songLength: number | null;
  /** The set has no audio file of the name the beatmap gives: the playback is silent. */
  readonly audioMissing: boolean;
}

/**
 * Loads everything a playback needs and creates its session, held at the
 * start. Throws `PlayLoadError` or an IPC error; what was created before a
 * failure is released.
 */
export async function setUpPlayback(options: PlaybackSetupOptions): Promise<PlaybackSetup> {
  const { audio, master, music } = options;
  const replay = options.replay === null ? null : await loadReplay(options.replay);
  const playedAt = replay?.timestamp ?? Date.now();
  const rules = replay === null ? autoRules(options.autoMods) : replayRules(replay);
  const look = options.renderer.look();
  const data = await loadPlayData(options.target, rules, look);
  const bank = new SampleBank(audio, { destination: master });
  const samples = playedSampleFolder(data.manifest, look);
  const hitSounds = new HitSoundPlayer(bank, createSampleSources(samples, data.skin));
  const rendererPromise = createPlaybackRenderer(data, rules, options.renderer);
  try {
    const [renderer, , buffer, missingSamples] = await Promise.all([
      rendererPromise,
      // Nothing is drawn before the widgets' font is there: the picture is
      // the same on every computer.
      loadHudFont().catch((error: unknown) => {
        console.error(error);
        throw new PlayLoadError('The font of the HUD cannot be loaded.');
      }),
      data.audioUrl === null
        ? Promise.resolve(null)
        : loadSong(audio, data.audioUrl, options.opensStudio === true, options.songNotice).catch(
            (error: unknown) => {
              console.error(error);
              throw new PlayLoadError('The audio file cannot be loaded or decoded.');
            },
          ),
      hitSounds.preload(data.beatmap),
    ]);
    if (missingSamples.length > 0) {
      // Not worth refusing to play: those sounds stay silent.
      console.warn('Samples that could not be loaded:', missingSamples);
    }
    music.setBuffer(buffer);
    const { startTime, range } = playRange(data, rules);
    const beatmap = data.beatmap;
    const { frames, keyFrames } = playFrames(
      beatmap,
      replay === null ? { auto: options.auto } : { replay },
      rules,
      options.showAssistClicks ?? false,
    );
    let current: PlayParts = { data, rules, replay, frames, keyFrames, startTime };
    // Each game sound clip of the project hears its own skin's sounds: set once the project is
    // there (`PlayerSounds`); a session asks at each sound, so it holds no copy.
    let route: SessionOptions['hitSoundsAt'] | null = null;
    let routeMusic: SessionOptions['musicLevelAt'] | null = null;
    let routeSpeed: SessionOptions['songSpeedAt'] | null = null;
    const sessionOf = (played: GameFrame[], keys: KeyFrame[]): PlaybackSession => {
      const widgets = new WidgetFeed(options.notice);
      current = { data, rules, replay, frames: played, keyFrames: keys, startTime };
      const session = createPlaySession(current, {
        // The renderer of a session made later is set by its owner (it may have been replaced).
        renderer,
        music,
        hitSounds,
        hitSoundsAt: (time, part) => route?.(time, part) ?? null,
        musicLevelAt: (time) => routeMusic?.(time) ?? null,
        songSpeedAt: (time) => routeSpeed?.(time) ?? null,
        widgets,
        audioOffsetMs: () => options.renderer.look().audioOffsetMs,
      });
      feedWidgets(widgets, session.events, {
        data,
        rules,
        target: options.target,
        replay,
        startTime,
        playedAt,
        replayId: options.replay?.id ?? null,
        boards: (drawsPlace) => options.renderer.boards(drawsPlace),
        kept: () => options.renderer.kept?.(),
        cardPlaces:
          options.renderer.cardPlaces === undefined
            ? undefined
            : (judged) =>
                options.renderer.cardPlaces!({
                  ...judged,
                  play: { data, rules, replay },
                  result: session.result,
                }),
      });
      return session;
    };
    const session = sessionOf(frames, keyFrames);
    session.setPlaybackSpeed(options.speed);
    return {
      data,
      replay,
      playedAt,
      rules,
      notices: replay === null ? [] : replayNotices(replay),
      renderer,
      bank,
      hitSounds,
      routeHitSounds: (choose, musicLevel = null, songSpeed = null) => {
        route = choose;
        routeMusic = musicLevel;
        routeSpeed = songSpeed;
      },
      session,
      autoSession: (auto) => sessionOf(auto, autoKeyFrames(auto)),
      parts: () => current,
      range,
      songLength: buffer === null ? null : buffer.duration * 1000,
      audioMissing: data.audioUrl === null,
    };
  } catch (error) {
    void rendererPromise.then(
      (renderer) => renderer.destroy(),
      () => {},
    );
    bank.dispose();
    throw error;
  }
}
