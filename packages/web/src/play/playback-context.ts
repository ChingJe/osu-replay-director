/**
 * The context the parts of a mounted playback share (`PlayContext`): the state that changes while
 * it loads and plays, and the few operations the parts ask of the screen.
 */

import type { ProjectPlay } from '@ord/core';
import type { MusicPlayer } from '../audio/music-player.ts';
import { applyAudibleVolume } from '../audio/volume-sync.ts';
import { projectVideoLook } from '../playback/video-look.ts';
import { leaderboardQuery } from '../playback/widget-sources.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { ProjectHost } from '../studio/versions/project-host.ts';
import { windowFullScreen } from '../window-full-screen.ts';
import { showLoadFailure } from './playback-chrome.ts';
import type { PlaybackChrome } from './playback-chrome.ts';
import type { PlayContext, PlayController, PlaybackOptions, Resume } from './playback-types.ts';

export interface PlayContextParts {
  readonly options: PlaybackOptions;
  readonly project: ProjectHost;
  readonly controller: PlayController;
  readonly music: MusicPlayer;
  readonly chrome: PlaybackChrome;
  readonly signal: AbortSignal;
  /** What the playback goes on from, when it replaces another. */
  readonly resume: Resume | null;
  readonly applyPrefs: (next: Prefs, resume: () => Resume) => void;
  /** Loads the playback again when it is not loaded with the look it should have. */
  readonly syncLook: () => void;
  /** Gives the project the default skin when the library lacks its skin. */
  readonly repairSkin: () => Promise<void>;
  /** Takes the playback down. */
  readonly dispose: () => void;
}

/** The context of a playback that is about to load. */
export function createPlayContext(parts: PlayContextParts): PlayContext {
  const { options, project, controller, music, chrome, resume } = parts;
  const { master } = options;
  const ctx: PlayContext = {
    options,
    project,
    controller,
    music,
    fullScreen: windowFullScreen(),
    chrome,
    signal: parts.signal,
    timing: {
      clock: (time) => ctx.loaded?.studio.timing.clock(time) ?? null,
      shown: (time) => ctx.loaded?.studio.timing.shown(time) ?? null,
      playfield: (time) => ctx.loaded?.studio.timing.playfield(time) ?? null,
    },
    rendererSettings: {
      stage: chrome.stage,
      showHit300: options.showHit300,
      look: () => ctx.look,
      video: () => projectVideoLook(project.video, ctx.videoPrefs, ctx.timing),
      leaderboard: () => leaderboardQuery(project.video.timeline ?? { video: [] }),
      hudHidden: () => controller.hudHidden,
    },
    loaded: null,
    volume: options.volume,
    look: options.playback,
    videoPrefs: loadPrefs(),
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
        ...(studio?.active === true
          ? { video: studio.position() }
          : resume?.video === undefined
            ? {}
            : { video: resume.video }),
      };
    },
    exit(show?: ProjectPlay, importTokens?: readonly string[]) {
      void options.canLeave().then((leave) => {
        if (!leave) return;
        parts.dispose();
        options.onExit(show, importTokens);
      });
    },
    wake: () => controller.wake(),
    applyPrefs: parts.applyPrefs,
    syncLook: parts.syncLook,
    repairSkin: parts.repairSkin,
    fail: (error) => showLoadFailure(chrome, options.replay !== null, error),
  };
  return ctx;
}
