/**
 * Sets up a playback: the data, the renderer, the samples, the music and the
 * session playing Auto's inputs, everything the playback screen drives once
 * it is loaded.
 */

import {
  beatmapEndTime,
  createGame,
  generateAutoInputs,
  resolveComboColours,
  stableRules,
} from '@ord/core';
import type { AppliedMod, AutoCursorOptions, AutoCursorStyle, RuleSet } from '@ord/core';
import { HitSoundPlayer } from '../audio/hitsound-player.ts';
import { createSampleSources } from '../audio/hitsounds.ts';
import { loadAudioBuffer } from '../audio/music-player.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import { SampleBank } from '../audio/sample-bank.ts';
import { HUD_ELEMENT_IDS } from '../render/hud/element.ts';
import { GameRenderer } from '../render/renderer.ts';
import type { TimelineRange } from './controls.ts';
import { PlayLoadError, loadPlayData } from './load.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { PlaybackSession } from './session.ts';
import { playStartTime } from './start-time.ts';

/** Auto plays by stable's rules, without mods. */
const AUTO_RULES: RuleSet = stableRules;
const AUTO_MODS: readonly AppliedMod[] = [];

/** Background dim of the playback, 0–1. */
const BACKGROUND_DIM = 0.7;

/**
 * Applies the "hide UI" toggle: it hides every element of the HUD; the
 * judgements and the cursor stay.
 */
export function showHud(renderer: GameRenderer, shown: boolean): void {
  for (const id of HUD_ELEMENT_IDS) renderer.setHudElementVisible(id, shown);
}

/** How a playback's renderer is made. */
export interface RendererSettings {
  /** The element the renderer's canvas goes into. */
  readonly stage: HTMLElement;
  readonly showHit300: boolean;
  /** Whether the "hide UI" toggle is on right now. */
  hudHidden(): boolean;
}

/** Creates a renderer for the playback of `data`. */
export async function createPlaybackRenderer(
  data: PlayData,
  settings: RendererSettings,
): Promise<GameRenderer> {
  const renderer = await GameRenderer.create({
    container: settings.stage,
    beatmap: data.beatmap,
    hitWindows: AUTO_RULES.hitWindows(data.beatmap.difficulty, AUTO_MODS),
    skin: data.skin,
    comboColours: resolveComboColours(data.parsed.colours.combo, data.skin.ini.colours.combo),
    sliderBorder: data.parsed.colours.sliderBorder,
    sliderTrackOverride: data.parsed.colours.sliderTrackOverride,
    backgroundUrl: data.backgroundUrl,
    options: {
      hidden: false,
      backgroundDim: BACKGROUND_DIM,
      hideHit300: !settings.showHit300,
    },
  });
  showHud(renderer, !settings.hudHidden());
  return renderer;
}

export interface PlaybackSetupOptions {
  readonly target: PlayTarget;
  readonly autoCursorStyle: AutoCursorStyle;
  /** Playback speed to start with. */
  readonly speed: number;
  readonly renderer: RendererSettings;
  /** The audio graph of the page, and the music player (the clock) the session runs on. */
  readonly audio: AudioContext;
  readonly master: AudioNode;
  readonly music: MusicPlayer;
}

export interface PlaybackSetup {
  readonly data: PlayData;
  readonly renderer: GameRenderer;
  readonly bank: SampleBank;
  readonly session: PlaybackSession;
  readonly range: TimelineRange;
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
  const data = await loadPlayData(options.target);
  const bank = new SampleBank(audio, { destination: master });
  const hitSounds = new HitSoundPlayer(bank, createSampleSources(data.manifest, data.skin));
  const rendererPromise = createPlaybackRenderer(data, options.renderer);
  try {
    const [renderer, buffer, missingSamples] = await Promise.all([
      rendererPromise,
      data.audioUrl === null
        ? Promise.resolve(null)
        : loadAudioBuffer(audio, data.audioUrl).catch((error: unknown) => {
            console.error(error);
            throw new PlayLoadError('The audio file cannot be loaded or decoded.');
          }),
      hitSounds.preload(data.beatmap),
    ]);
    if (missingSamples.length > 0) {
      // Not worth refusing to play: those sounds stay silent.
      console.warn('Samples that could not be loaded:', missingSamples);
    }
    music.setBuffer(buffer);
    const startTime = playStartTime(data.beatmap, data.parsed.general.audioLeadIn);
    const range: TimelineRange = {
      start: startTime,
      end: Math.max(startTime + 1, beatmapEndTime(data.beatmap) + 1000),
    };
    const beatmap = data.beatmap;
    const cursor: AutoCursorOptions = { style: options.autoCursorStyle };
    const session = new PlaybackSession({
      beatmap,
      inputs: generateAutoInputs(beatmap, { cursor }),
      mods: AUTO_MODS,
      createGame: () => createGame(beatmap, { rules: AUTO_RULES, mods: AUTO_MODS }),
      introStart: startTime,
      renderer,
      music,
      hitSounds,
      spinnerFrequencyModulate: data.skin.ini.general.spinnerFrequencyModulate,
    });
    session.setPlaybackSpeed(options.speed);
    return { data, renderer, bank, session, range, audioMissing: data.audioUrl === null };
  } catch (error) {
    void rendererPromise.then(
      (renderer) => renderer.destroy(),
      () => {},
    );
    bank.dispose();
    throw error;
  }
}
