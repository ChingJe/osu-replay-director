/**
 * How the player screen hosts the studio: the studio made on a loaded playback, wired to its
 * controller, its renderer and the player's bars. The project it edits is the state `ProjectHost`
 * makes for the play.
 */

import { beatmapFacts, beatmapTempo, lastObjectEnd, sceneFacts } from '@ord/core';
import type { LayoutRect, ReplayInfo } from '@ord/core';
import type { PlayFacts, SkinEnvironment } from '@ord/core/edit';
import type { SkinSource } from '../render/types.ts';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import { skinName } from '../library/skin-name.ts';
import type { PlaybackController } from './playback-controller.ts';
import type { ProjectSkins } from './project-skins.ts';
import type { PlayerPanel } from './player-panel.ts';
import { boardsVersionOf } from '../playback/boards-version.ts';
import type { MarkersContent } from '../playback/timeline-markers.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { PlaybackSetup } from '../playback/playback-setup.ts';
import { projectVideoLook } from '../playback/video-look.ts';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { ToastKind } from '../messages.ts';
import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import type { StartSeedSource } from '../layout-presets/start-seed-source.ts';
import { tellOfStudioSong } from '../audio/long-song.ts';
import { beatmapVideoFile } from '../assets/beatmap-video-import.ts';
import { asksBestScores } from '../export/job-online.ts';
import {
  PlayScenesCache,
  loadPlayScenes,
  scenesOfPlays,
  sourcesInTime,
} from '../studio/preview/play-scenes.ts';
import type { PlayScenes } from '../studio/preview/play-scenes.ts';
import { showSongNotice } from './song-notice.ts';
import { exposeScenesHook } from './test-hook.ts';
import { Studio } from '../studio/studio.ts';
import type { StudioConfig } from '../studio/control/config.ts';
import type { OtherPlayLoaded } from '../studio/control/other-play.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { ThumbnailHost } from '../studio/workspace/workspaces.ts';

/** What the studio is made on: the player screen's parts and the loaded playback. */
export interface StudioHost {
  readonly screen: HTMLElement;
  readonly view: HTMLElement;
  readonly stage: HTMLElement;
  /** The top bar, and the control the studio's go before. */
  readonly top: HTMLElement;
  readonly controlsAnchor: HTMLElement;
  readonly panel: PlayerPanel;
  readonly controller: PlaybackController<PlaybackSetup['session'], PlaybackSetup['renderer']>;
  readonly project: StudioState;
  readonly setup: PlaybackSetup;
  /** The facts of the play the time line is cut from. */
  readonly facts: Readonly<PlayFacts>;
  /** The first play's replay; null for Auto. */
  readonly replay: ReplayInfo | null;
  readonly others: readonly OtherPlayLoaded[];
  readonly opponent: StudioConfig['opponent'];
  readonly markers: MarkersContent;
  /** The project's frame length now, ms. */
  frameMs(): number;
  readonly timing: PlayerTiming;
  readonly skins: Pick<ProjectSkins, 'saveThumbnail'>;
  /** The loaded skin of an environment a HUD part draws with; null where the first skin's serves. */
  skinOf(environment: SkinEnvironment): SkinSource | null;
  /** The player's settings now. */
  prefs(): Prefs;
  /** Keeps `percent` as the studio's listening volume. */
  setListenVolume(percent: number): void;
  /** Applies settings a layout preset gives; the playback loads again when the look changed. */
  applyPrefs(next: Prefs): void;
  openSettings(page: 'video' | 'api'): void;
  /** The user's layout presets. */
  readonly layoutPresets: LayoutPresetLibrary;
  /** What a new project starts with now (see `StudioConfig.startSeed`). */
  readonly startSeed: Pick<StartSeedSource, 'seed' | 'load' | 'subscribe'>;
  /** The project's file, for the header's save state and Ctrl+S. */
  readonly file: StudioConfig['file'];
  /** Leaves the player for the library's Projects tab, on this play's versions. */
  showInProjects(): void;
  readonly compare?: StudioConfig['compare'];
  /** Leaves the player for the library, which imports the files `tokens` name. */
  showInLibrary(tokens: readonly string[]): void;
  /** How the user sized the studio's panels, and the place to keep a new size. */
  readonly layout: StudioConfig['layout'];
  /** The difficulty played (the scenes look the website's data up by it). */
  readonly target: PlayTarget;
  toast(message: string, kind?: ToastKind): void;
  /** The picture's area changed. */
  wake(): void;
  /** The studio opened or closed: the playback is loaded with the look the studio or the player has. */
  syncLook(open: boolean): void;
  /** The studio opened or closed (the top bar's controls differ between them). */
  onStudio(open: boolean): void;
}

/**
 * Where the thumbnail of the play `host` plays takes its data: the play's scene data (as its
 * scenes show it); without it (it could not be made, or takes too long), what the beatmap and the
 * replay's header say.
 */
function thumbnailHost(host: StudioHost, scenes: PlayScenesCache): ThumbnailHost {
  const playScenes = async (): Promise<PlayScenes | null> =>
    (await sourcesInTime(() => host.controller.current?.session ?? null))
      ? scenes.playScenes()
      : null;
  return {
    retry: () => scenes.retry(),
    save: (draw) => host.skins.saveThumbnail(draw),
    async projectData(query) {
      const [played, skin] = await Promise.all([playScenes(), skinName(host.target.skinId)]);
      const { data, replay } = host.setup;
      const { metadata } = data.parsed;
      const map = `${metadata.artist} - ${metadata.title} [${metadata.version}]`;
      if (played !== null) {
        return {
          // Auto's play is dated as its playback, its text and its videos are.
          // The place is on the board of the thumbnail's own Data.
          facts: sceneFacts(played.dataFor(query), skin, host.setup.playedAt, metadata),
          backgroundUrl: played.data.beatmap.backgroundUrl,
          avatarUrl: played.avatarUrl,
          label: `${played.data.player.name} — ${map}`,
        };
      }
      const player = replay === null ? 'Auto' : (replay.playerName ?? '');
      const bpm = beatmapTempo(
        data.parsed.timingPoints,
        lastObjectEnd(data.beatmap.hitObjects),
      ).main;
      const facts = beatmapFacts({ ...metadata, starRating: null, bpm }, skin, metadata);
      const background = data.parsed.events.background;
      return {
        facts: { ...facts, values: { ...facts.values, player } },
        backgroundUrl:
          background === null ? null : beatmapSetFileUrlByName(data.manifest, background.filename),
        avatarUrl: null,
        partial: true,
        label: `${player} — ${map}`,
      };
    },
  };
}

/** The studio of a loaded playback. */
export function mountStudio(host: StudioHost): Studio {
  const { controller, project, setup, panel, top, controlsAnchor } = host;
  const { data, range } = setup;
  const { facts } = host;
  const scenes = new PlayScenesCache({
    load: (signal) => {
      const first = loadPlayScenes({
        setup,
        target: host.target,
        signal,
        bestScores: asksBestScores(project.timeline),
        session: () => controller.current?.session ?? null,
      });
      const others = host.others.map(({ parts, session }) =>
        loadPlayScenes({
          setup: parts,
          target: host.target,
          signal,
          bestScores: false,
          session: () => session,
        }),
      );
      return scenesOfPlays([first, ...others]);
    },
    source: () => controller.current?.session ?? null,
    board: () => boardsVersionOf(controller.current?.session, host.others),
  });
  exposeScenesHook(scenes);
  const studio: Studio = new Studio(host.timing.clock, {
    screen: host.screen,
    view: host.view,
    stage: host.stage,
    state: project,
    controller: {
      get current() {
        return controller.current;
      },
      get speed() {
        return controller.speed;
      },
      scrubStart: () => controller.scrubStart(),
      scrub: (time) => controller.scrub(time),
      scrubEnd: () => controller.scrubEnd(),
      scrubTakeBack: () => controller.scrubTakeBack(),
      seekTo: (time) => controller.seekTo(time),
      playPause: () => controller.playPause(),
      get playing() {
        return controller.playing;
      },
      setDelegate: (delegate) => controller.setDelegate(delegate),
      moveSessionTo: (time) => controller.moveSessionTo(time),
      wake: () => controller.wake(),
      pause: () => controller.pause(),
    },
    thumbnail: thumbnailHost(host, scenes),
    redraw: () =>
      controller.current?.renderer.setVideo(
        projectVideoLook(project.project, host.timing, host.skinOf),
      ),
    boxes: (): ReadonlyMap<string, LayoutRect> =>
      controller.current?.renderer.elementBoxes() ?? new Map(),
    range,
    facts: { first: facts, others: host.others },
    replay: host.replay,
    others: host.others,
    opponent: host.opponent,
    parts: () => setup.parts(),
    frameMs: () => host.frameMs(),
    songUrl: data.audioUrl,
    beatmapVideo: beatmapVideoFile(data.parsed, data.manifest),
    scenes,
    markers: host.markers,
    breaks: data.beatmap.breaks.map((period) => ({
      start: period.startTime,
      end: period.endTime,
    })),
    toast: (message, kind) => host.toast(message, kind),
    layoutPresets: host.layoutPresets,
    startSeed: host.startSeed,
    file: host.file,
    showInProjects: () => host.showInProjects(),
    ...(host.compare === undefined ? {} : { compare: host.compare }),
    showInLibrary: (tokens) => host.showInLibrary(tokens),
    layout: host.layout,
    prefs: () => host.prefs(),
    setListenVolume: (percent) => host.setListenVolume(percent),
    applyPrefs: (next) => host.applyPrefs(next),
    openSettings: (page) => host.openSettings(page),
    onToggle(open) {
      // Open, its button ("Playback view") is in the top bar; closed, in the transport row,
      // which has room for it on any window.
      if (open) top.insertBefore(studio.button, controlsAnchor);
      else panel.insertControl(studio.button);
      host.wake();
      host.onStudio(open);
      if (open && data.audioUrl !== null) tellOfStudioSong(data.audioUrl, showSongNotice);
      host.syncLook(open);
    },
  });
  panel.onTime(() => studio.setTime());
  // The project's name and save state follow the title.
  const title = top.querySelector('.playback-title');
  if (title === null) top.prepend(studio.saveStatus);
  else title.after(studio.saveStatus);
  if (studio.compareButton !== null) top.insertBefore(studio.compareButton, controlsAnchor);
  top.insertBefore(studio.workspaces.element, controlsAnchor);
  top.insertBefore(studio.status, controlsAnchor);
  panel.insertControl(studio.inOutControls);
  panel.insertControl(studio.listenControl);
  panel.insertControl(studio.button);
  return studio;
}
