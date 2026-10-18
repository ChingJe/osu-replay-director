/**
 * Sets up a playback: the data, the renderer, the samples, the music and the
 * Auto session, everything the playback screen drives once it is loaded.
 */

import { beatmapEndTime, resolveComboColours, stableRules } from '@ord/core';
import type { AutoCursorStyle } from '@ord/core';
import { HitSoundPlayer } from '../audio/hitsound-player.ts';
import { createSampleSources } from '../audio/hitsounds.ts';
import { loadAudioBuffer } from '../audio/music-player.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import { SampleBank } from '../audio/sample-bank.ts';
import { GameRenderer } from '../render/renderer.ts';
import type { HiddenParts } from '../render/types.ts';
import type { TimelineRange } from './controls.ts';
import { PlayLoadError, loadPlayData } from './load.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { AutoSession } from './session.ts';
import { playStartTime } from './start-time.ts';

/** The parts the "hide UI" toggle hides: everything of the HUD; the judgements and the cursor stay. */
const HIDDEN_HUD: Readonly<HiddenParts> = Object.freeze({
  score: true,
  combo: true,
  health: true,
  skip: true,
  countdown: true,
  judgements: false,
  cursor: false,
});

/** Background dim of the playback, 0–1. */
const BACKGROUND_DIM = 0.7;

/** What the renderer hides with the "hide UI" toggle on or off. */
export function hiddenParts(hudHidden: boolean): Readonly<HiddenParts> | null {
  return hudHidden ? HIDDEN_HUD : null;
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
    // Auto plays by stable's rules without mods.
    hitWindows: stableRules.hitWindows(data.beatmap.difficulty, []),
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
  renderer.setHiddenParts(hiddenParts(settings.hudHidden()));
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
  readonly session: AutoSession;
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
    const session = new AutoSession({
      beatmap: data.beatmap,
      introStart: startTime,
      autoCursor: { style: options.autoCursorStyle },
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
