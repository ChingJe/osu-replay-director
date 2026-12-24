/**
 * The context the parts of a mounted playback share (`PlayContext`): the state that changes while
 * it loads and plays, and the few operations the parts ask of the screen.
 */

import { REFERENCE_FRAMES } from '@ord/core';
import type { ProjectPlay } from '@ord/core';
import type { SkinEnvironment } from '@ord/core/edit';
import type { SkinSource } from '../render/types.ts';
import type { MusicPlayer } from '../audio/music-player.ts';
import type { AutoSettings, Prefs } from '../prefs/prefs.ts';
import { applyAudibleVolume } from '../audio/volume-sync.ts';
import { projectVideoLook } from '../playback/video-look.ts';
import type { ProjectHost } from '../studio/versions/project-host.ts';
import type { StartSeedSource } from '../layout-presets/start-seed-source.ts';
import { windowFullScreen } from '../window-full-screen.ts';
import { showLoadFailure } from './playback-chrome.ts';
import { cardPlacesOfPlay } from '../export/play-card-places.ts';
import type { PlaybackChrome } from './playback-chrome.ts';
import type { ProjectSkins } from './project-skins.ts';
import { carryOver } from './resume-carry.ts';
import type { PlayContext, PlayController, PlaybackOptions, Resume } from './playback-types.ts';

export interface PlayContextParts {
  readonly options: PlaybackOptions;
  readonly project: ProjectHost;
  /** What a new project starts with now (see `PlayContext.startSeed`). */
  readonly startSeed: Pick<StartSeedSource, 'seed' | 'load' | 'subscribe'>;
  readonly controller: PlayController;
  readonly music: MusicPlayer;
  readonly chrome: PlaybackChrome;
  readonly signal: AbortSignal;
  /** What the playback goes on from, when it replaces another. */
  readonly resume: Resume | null;
  readonly applyPrefs: (next: Prefs) => void;
  /** The options the playback is loaded with: the project's look and Auto play, the settings' audio offset. */
  readonly wanted: () => PlaybackOptions;
  /** Auto's options changed: the project's Auto play. */
  readonly changeAuto: (auto: AutoSettings) => void;
  readonly dragAuto: (auto: AutoSettings | null) => void;
  /** Auto's mods were applied in the studio: the project's, as a step of its own. */
  readonly changeAutoMods: (auto: AutoSettings) => void;
  /**
   * What takes back the change of Auto's mods that the load which just failed was made for; null
   * when that load was not made for one.
   */
  readonly modsUndo: () => (() => void) | null;
  /** The studio opened (`true`) or closed: sets the look again, and loads the playback again if it changed. */
  readonly syncLook: (open: boolean) => void;
  /** The skins of the project that cannot be read. */
  readonly skins: ProjectSkins;
  /** The loaded skin of an environment a HUD part draws with (see `PlayerPlays.skinOf`); null before there is one. */
  readonly skinOf: (environment: SkinEnvironment) => SkinSource | null;
  /** Takes the playback down. */
  readonly dispose: () => void;
}

/** The context of a playback that is about to load. */
export function createPlayContext(parts: PlayContextParts): PlayContext {
  const { options, project, controller, music, chrome, resume } = parts;
  const { master } = options;
  let leaving = false;
  let pending: { show?: ProjectPlay | undefined; importTokens?: readonly string[] | undefined } =
    {};
  const ctx: PlayContext = {
    options,
    project,
    startSeed: parts.startSeed,
    controller,
    music,
    fullScreen: windowFullScreen(),
    chrome,
    signal: parts.signal,
    timing: {
      clock: (time) =>
        ctx.loaded?.studio.timing.clock(time, ctx.loaded.failure?.progress ?? null) ?? null,
      shown: (at) => ctx.loaded?.studio.timing.shown(at) ?? null,
      playfield: (moment) => ctx.loaded?.studio.timing.playfield(moment) ?? null,
      skinAt: (moment) => ctx.loaded?.studio.timing.skinAt(moment) ?? null,
      look: (moment) => ctx.loaded?.studio.timing.look(moment) ?? null,
      failing: (moment) => ctx.loaded?.studio.timing.failing(moment) ?? true,
      scene: (moment) => ctx.loaded?.studio.timing.scene(moment) ?? null,
    },
    // The renderer's first 300s setting is the project's, read when a renderer is made.
    get rendererSettings(): PlayContext['rendererSettings'] {
      return {
        stage: chrome.stage,
        frame: () => REFERENCE_FRAMES[project.shape],
        showHit300: parts.wanted().showHit300,
        look: () => ctx.look,
        video: () => projectVideoLook(project.video, ctx.timing, ctx.skinOf),
        boards: (drawsPlace) => project.boardsFor(drawsPlace),
        cardPlaces: cardPlacesOfPlay,
        kept: () => project.website,
        hudHidden: () => controller.hudHidden,
      };
    },
    skinOf: (environment) => parts.skinOf(environment),
    loaded: null,
    volume: options.volume,
    look: options.playback,
    disposed: false,
    applyVolumes: () =>
      applyAudibleVolume(ctx.volume, { master, music, effects: ctx.loaded?.bank ?? null }),
    here: () => {
      const session = controller.current?.session;
      const studio = ctx.loaded?.studio;
      return {
        time: session?.time ?? null,
        playing: session?.playing ?? false,
        speed: controller.speed,
        hudHidden: controller.hudHidden,
        studio: studio?.active ?? resume?.studio ?? false,
        // The studio's own position: its playhead is in video time, not the player's.
        ...carryOver(studio, resume),
      };
    },
    exit(show?: ProjectPlay, importTokens?: readonly string[]) {
      // A leave under way (waiting for the saves, or for the answer to the unsaved dialog) takes
      // the later asks in: Esc and a click on Library must not take the playback down twice. A
      // later ask that names where to go (a play's versions, files to show) replaces the
      // arguments the leave goes on with; a plain one keeps them. A context that has left stays
      // left.
      if (show !== undefined || importTokens !== undefined) pending = { show, importTokens };
      if (leaving) return;
      leaving = true;
      options.canLeave().then(
        (leave) => {
          if (!leave) {
            leaving = false;
            return;
          }
          // `leaving` stays set: the playback is gone, and no later ask leaves it again.
          parts.dispose();
          options.onExit(pending.show, pending.importTokens);
        },
        (error: unknown) => {
          leaving = false;
          throw error;
        },
      );
    },
    wake: () => controller.wake(),
    applyPrefs: parts.applyPrefs,
    wanted: parts.wanted,
    changeAuto: (auto) => parts.changeAuto(auto),
    dragAuto: (auto) => parts.dragAuto(auto),
    changeAutoMods: (auto) => parts.changeAutoMods(auto),
    syncLook: parts.syncLook,
    skins: parts.skins,
    fail: (error) => showLoadFailure(chrome, options.replay !== null, error, parts.modsUndo()),
  };
  return ctx;
}
