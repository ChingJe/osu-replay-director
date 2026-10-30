/**
 * How the player screen hosts the studio: the project it edits (read from the page's storage
 * for the replay or difficulty, and kept there after every change), and the studio made on a
 * loaded playback, wired to its controller, its renderer and the player's bars.
 */

import { beatmapEndTime, beatmapFacts, clockRate, sceneFacts, skipTargetTime } from '@ord/core';
import type { LayoutRect, ProgramSettings } from '@ord/core';
import { call } from '../ipc.ts';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import type { PlaybackController } from '../play/playback-controller.ts';
import type { PlayerPanel } from '../play/player-panel.ts';
import type { MarkersContent } from '../play/timeline-markers-view.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { PlaybackSetup } from '../playback/playback-setup.ts';
import type { ElementClock } from '../render/types.ts';
import { playExtent, playbackStart } from '../playback/start-time.ts';
import { projectTheme, projectVideoLook } from '../playback/video-look.ts';
import type { Prefs } from '../prefs.ts';
import type { ToastKind } from '../ui/toast.ts';
import type { ProfileLibrary } from '../profiles-ui/profile-library.ts';
import { loadProject, projectKey, saveProject } from './project.ts';
import type { SceneDefaults } from './project.ts';
import { SceneMonitor, loadPlayScenes } from './scene-monitor.ts';
import { Studio } from './studio.ts';
import { StudioState } from './studio-state.ts';
import type { ThumbnailHost } from './studio-workspaces.ts';

/**
 * The project of the replay `replayId` (null: Auto on the difficulty `target`), kept in the
 * page's storage after every change. A new one has the time line of `program`, and one without
 * scenes of its own (new, or kept before projects had them) the scenes `scenes`.
 */
export function openProject(
  target: { readonly setId: string; readonly filename: string },
  replayId: string | null,
  program: Omit<ProgramSettings, 'segments'>,
  scenes: SceneDefaults,
): StudioState {
  const key =
    replayId === null
      ? projectKey.auto(target.setId, target.filename)
      : projectKey.replay(replayId);
  const state = new StudioState(loadProject(key, { ...program, segments: [] }, scenes));
  state.subscribe((change) => {
    if (change === 'project' && !state.dragging) saveProject(key, state.committed);
  });
  return state;
}

/** What the studio is made on: the player screen's parts and the loaded playback. */
export interface StudioHost {
  readonly screen: HTMLElement;
  readonly view: HTMLElement;
  readonly stage: HTMLElement;
  /** The top bar, and the button the studio's go before. */
  readonly top: HTMLElement;
  readonly exportButton: HTMLElement;
  readonly panel: PlayerPanel;
  readonly controller: PlaybackController<PlaybackSetup['session'], PlaybackSetup['renderer']>;
  readonly project: StudioState;
  readonly setup: PlaybackSetup;
  readonly markers: MarkersContent;
  /** Whether the playback starts after the intro (the play's extent depends on it). */
  readonly skipIntro: boolean;
  /** The settings the video's look reads now (the scenes' accent). */
  videoPrefs(): Pick<Prefs, 'export'>;
  /** The player's settings now. */
  prefs(): Prefs;
  /** Applies settings a style profile gives; the playback loads again when the look changed. */
  applyPrefs(next: Prefs): void;
  /** The user's style profiles. */
  readonly profiles: ProfileLibrary;
  /** The difficulty played (the scenes look the website's data up by it). */
  readonly target: PlayTarget;
  setMuted(muted: boolean): void;
  ensureAudio(): void;
  toast(message: string, kind?: ToastKind): void;
  isFullScreen(): boolean;
  /** The picture's area changed. */
  wake(): void;
}

/**
 * Where the thumbnail of the play `host` plays takes its data: the play's scene data (as its
 * scenes show it); without it (it could not be made), what the beatmap and the replay's header
 * say.
 */
function thumbnailHost(host: StudioHost, scenes: SceneMonitor): ThumbnailHost {
  const skinName = async (): Promise<string> => {
    try {
      const skins = await call('library.listSkins', {});
      return skins.find((skin) => skin.id === host.target.skinId)?.name ?? '';
    } catch {
      return '';
    }
  };
  return {
    skinName,
    async projectData() {
      const [played, skin] = await Promise.all([scenes.playScenes(), skinName()]);
      const { data, replay } = host.setup;
      const { metadata } = data.parsed;
      const map = `${metadata.artist} - ${metadata.title} [${metadata.version}]`;
      if (played !== null) {
        return {
          facts: sceneFacts(played.data, skin, Date.now(), metadata),
          backgroundUrl: played.data.beatmap.backgroundUrl,
          avatarUrl: played.avatarUrl,
          label: `${played.data.player.name} — ${map}`,
        };
      }
      const player = replay === null ? 'Auto' : (replay.playerName ?? '');
      const facts = beatmapFacts({ ...metadata, starRating: null }, skin, metadata);
      const background = data.parsed.events.background;
      return {
        facts: { ...facts, values: { ...facts.values, player } },
        backgroundUrl:
          background === null ? null : beatmapSetFileUrlByName(data.manifest, background.filename),
        avatarUrl: null,
        label: `${player} — ${map}`,
      };
    },
  };
}

/** The studio of a loaded playback. */
export function mountStudio(host: StudioHost): Studio {
  const { controller, project, setup, panel, top, exportButton } = host;
  const { data, rules, range } = setup;
  const extent = playExtent(
    playbackStart(range.start, skipTargetTime(data.beatmap), host.skipIntro),
    beatmapEndTime(data.beatmap, rules),
    host.markers.failTime,
    clockRate(rules.mods),
  );
  const scenes = new SceneMonitor({
    load: (signal) =>
      loadPlayScenes({
        setup,
        target: host.target,
        extent,
        signal,
        session: () => controller.current?.session ?? null,
      }),
    source: () => controller.current?.session ?? null,
    renderer: () => controller.current?.renderer ?? null,
    redraw: () => controller.wake(),
  });
  // The studio's element clock, once there is a studio (it draws the video while it is made).
  let made: Studio | null = null;
  const clock: ElementClock = (time) => made?.elementTime(time) ?? null;
  const studio: Studio = new Studio({
    screen: host.screen,
    view: host.view,
    stage: host.stage,
    state: project,
    controller: {
      get current() {
        return controller.current;
      },
      get hudHidden() {
        return controller.hudHidden;
      },
      get speed() {
        return controller.speed;
      },
      scrubStart: () => controller.scrubStart(),
      scrub: (time) => controller.scrub(time),
      scrubEnd: () => controller.scrubEnd(),
      setOverride: (override) => controller.setOverride(override),
      endOverride: () => controller.endOverride(),
      wake: () => controller.wake(),
      pause: () => controller.pause(),
    },
    thumbnail: thumbnailHost(host, scenes),
    redraw: () =>
      controller.current?.renderer.setVideo(
        projectVideoLook(project.project, host.videoPrefs(), clock),
      ),
    boxes: (): ReadonlyMap<string, LayoutRect> => {
      const playfield = project.layout.elements.find((element) => element.type === 'playfield');
      return controller.current?.renderer.elementBoxes(playfield?.id ?? 'playfield') ?? new Map();
    },
    range,
    play: extent,
    scenes,
    theme: () => projectTheme(project.project, host.videoPrefs()),
    markers: host.markers,
    breaks: data.beatmap.breaks.map((period) => ({
      start: period.startTime,
      end: period.endTime,
    })),
    setMuted: (muted) => host.setMuted(muted),
    ensureAudio: () => host.ensureAudio(),
    toast: (message, kind) => host.toast(message, kind),
    isFullScreen: () => host.isFullScreen(),
    profiles: host.profiles,
    prefs: () => host.prefs(),
    applyPrefs: (next) => host.applyPrefs(next),
    onToggle(open) {
      // Open, its button ("Player view") is in the top bar; closed, in the transport row,
      // which has room for it on any window.
      if (open) top.insertBefore(studio.button, exportButton);
      else panel.insertControl(studio.button);
      host.wake();
    },
  });
  made = studio;
  panel.onTime((time) => studio.setTime(time));
  top.insertBefore(studio.workspaces.element, exportButton);
  top.insertBefore(studio.status, exportButton);
  panel.insertControl(studio.button);
  return studio;
}
