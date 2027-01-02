/**
 * The types of the playback screen: the options it is mounted with, the playback it gives back,
 * what a reload goes on from, and the context the screen's parts share (`playback-view.ts`).
 */

import type { ProjectMeta, ProjectPlay, ReplayInfo } from '@ord/core';
import type { PlayFacts, SkinEnvironment, TimelineRules } from '@ord/core/edit';
import type { MusicPlayer } from '../audio/music-player.ts';
import type { AudioOutput } from '../audio/output.ts';
import type { VolumeSettings } from '../audio/volume.ts';
import type { PlaybackPrefs } from '../prefs/export-prefs.ts';
import type { StudioLayoutPrefs } from '../prefs/studio-layout-prefs.ts';
import type { AutoSettings, Prefs } from '../prefs/prefs.ts';
import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import type { StartSeedSource } from '../layout-presets/start-seed-source.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { PlaybackSetup, RendererSettings } from '../playback/playback-setup.ts';
import type { SkinSource } from '../render/types.ts';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { AutoGenerator } from '../playback/auto-generator.ts';
import type { OtherPlayWanted } from '../project/load-look.ts';
import type { SceneDefaults } from '../project/project.ts';
import type { TimelineSelection } from '../project/studio-state.ts';
import type { ProjectHost } from '../studio/versions/project-host.ts';
import type { Studio } from '../studio/studio.ts';
import type { StudioFacts } from '../studio/studio-facts.ts';
import type { StudioView } from '../studio/control/studio-view.ts';
import type { WindowFullScreen } from '../window-full-screen.ts';
import type { AutoOptions } from './auto-options.ts';
import type { OtherPlayLoaded } from '../studio/control/other-play.ts';
import type { PlaybackChrome } from './playback-chrome.ts';
import type { PlaybackController } from './playback-controller.ts';
import type { PlayerFailure } from './player-failure.ts';
import type { PlayerPanel } from './player-panel.ts';
import type { PlayerSounds } from './player-sounds.ts';
import type { ProjectSkins } from './project-skins.ts';

export interface PlaybackOptions {
  readonly target: PlayTarget;
  /** Where it opens, as `MountedPlayback.place` gave it; at the start when absent. */
  readonly resume?: Resume | undefined;
  /** The replay to play; null plays Auto. */
  readonly replay: ReplayInfo | null;
  /** The project's other plays, which are loaded beside this one for the studio. */
  readonly others?: readonly OtherPlayWanted[] | undefined;
  /** Shown in the top bar while loading. */
  readonly title: string;
  /** The MD5 of the beatmap's difficulty (lower-case hex). */
  readonly beatmapMd5: string;
  /** The id of the project to open; by default the version the play opens with. */
  readonly projectId?: string | undefined;
  /** Whether the studio is open when the playback has loaded. */
  readonly openStudio?: boolean | undefined;
  /** With `openStudio`: asks at once what a new vertical version starts from. */
  readonly newVertical?: boolean | undefined;
  /** How Auto plays, when it does. */
  readonly auto: AutoSettings;
  readonly showHit300: boolean;
  /** The background dim, the cursor size and the preview's audio offset when it starts. */
  readonly playback: PlaybackPrefs;
  /** The rules a new project's time line is laid out by (the cards, the failure screen, the HUD). */
  readonly timelineRules: TimelineRules;
  /** The scenes of the export settings: those of a project that has none of its own yet. */
  readonly scenes: SceneDefaults;
  /** The audio graph of the page: the context's output and the node everything plays through. */
  readonly output: AudioOutput<AudioContext>;
  readonly master: GainNode;
  /** The user's volumes when the playback starts. */
  readonly volume: VolumeSettings;
  /** The user changed the volumes in the player (to remember them). */
  onVolumeChange(volume: VolumeSettings): void;
  /** The user sized the studio's panels (to remember it). */
  onStudioLayoutChange(layout: StudioLayoutPrefs): void;
  /**
   * A layout preset set the settings (the skin, the gameplay look, Auto's cursor, the export
   * settings and volumes): to remember them. The playback loads again when what it shows changed.
   */
  onPrefsChange(prefs: Prefs): void;
  /** The user's layout presets. */
  readonly layoutPresets: LayoutPresetLibrary;
  /** Asks whether the player may be left (what it changed is written first); false stays. */
  canLeave(): Promise<boolean>;
  /**
   * Leaves the player; `show`: the library opens on the Projects tab, on this play's versions;
   * `importTokens`: the library imports the files they name (dropped on the studio) as it opens.
   */
  onExit(show?: ProjectPlay, importTokens?: readonly string[]): void;
}

/**
 * Where a playback reloaded (with another skin, or other Playback settings) goes on from: as
 * the one before was.
 */
export interface Resume {
  /** The time it was at; null when it had not loaded yet. */
  readonly time: number | null;
  readonly playing: boolean;
  readonly speed: number;
  readonly hudHidden: boolean;
  /** Whether the studio was open. */
  readonly studio: boolean;
  /** Whether the studio goes to the play's vertical version, or asks how to make one. */
  readonly vertical?: boolean;
  /** Where the studio's playhead was (video ms) and whether its preview played; with the studio open. */
  readonly video?: { readonly time: number; readonly playing: boolean };
  /** What the studio showed that is not in the project (zoom, scroll, tabs); with `video`. */
  readonly view?: StudioView;
  /** What was selected on the timeline, when the project is read from its file again. */
  readonly selected?: TimelineSelection;
}

/** A playback and where it is, to open it again after the page loaded anew. */
export interface PlaybackPlace {
  readonly setId: string;
  readonly filename: string;
  readonly title: string;
  readonly beatmapMd5: string;
  readonly projectId: string | undefined;
  readonly replay: ReplayInfo | null;
  readonly resume?: Resume;
}

export interface PlaybackFacts {
  readonly screen: 'player' | 'studio';
  /** The play is loaded, and in the studio its picture is there. */
  readonly ready: boolean;
  /** The layout preset the project uses; null for none. */
  readonly layout: string | null;
  readonly playing: boolean;
  /** Null while the studio is not open. */
  readonly studio: StudioFacts | null;
}

/** A project as its file holds it. */
export interface ProjectCopy {
  readonly meta: ProjectMeta;
  readonly project: unknown;
}

/** A playback on the screen. */
export interface MountedPlayback {
  /** Takes it down. */
  dispose(): void;
  /** The Playback settings or the volumes were changed elsewhere (the settings): shown at once. */
  setPrefs(look: PlaybackPrefs, volume: VolumeSettings): void;
  /** The volumes were changed elsewhere (the volume display): shown at once. */
  setVolume(volume: VolumeSettings): void;
  /**
   * Pauses it while something covers it (the settings); the function returned plays it on if it
   * was playing.
   */
  hold(): () => void;
  /** Where it is, and the project it shows (null before the project is written). */
  place(): { projectId: string | null; resume: Resume };
  facts(): PlaybackFacts;
  /** The project as it is now, and what is selected in it; null before the playback has loaded. */
  copy(): { project: ProjectCopy; selected: TimelineSelection } | null;
}

/**
 * A loaded playback, without its session and renderer: the controller owns those (it replaces
 * them), and they are read from its `current`.
 */
export interface Loaded extends Omit<
  PlaybackSetup,
  'renderer' | 'session' | 'autoSession' | 'parts' | 'hitSounds' | 'routeHitSounds'
> {
  /** Each game sound clip's own hit sounds (`PlayerSounds`). */
  readonly sounds: PlayerSounds;
  readonly failure: PlayerFailure | null;
  readonly panel: PlayerPanel;
  /** The studio around the picture. */
  readonly studio: Studio;
  /** Where a video time of the studio before this load is now (see `Attached.videoMap`). */
  readonly videoMap: (t: number) => number;
  /** Auto's cursor and options; null for a replay. */
  readonly auto: { readonly options: AutoOptions; readonly generator: AutoGenerator } | null;
  /** What the export's time line is cut from (the play's extent and speed). */
  readonly facts: PlayFacts;
  readonly others: readonly OtherPlayLoaded[];
}

/** The controller of the playback on the screen. */
export type PlayController = PlaybackController<
  PlaybackSetup['session'],
  PlaybackSetup['renderer']
>;

/**
 * What the parts of one mounted playback share: the options, the page's bars, the controller,
 * and the state that changes while the playback loads, plays and is set up again. The screen
 * (`playback-view.ts`) makes it; the parts that load the playback, hand it to the studio, export
 * it and listen to the window read and set it.
 */
export interface PlayContext {
  readonly options: PlaybackOptions;
  readonly project: ProjectHost;
  /** What a new project starts with now: the project's before it starts, and the studio's. */
  readonly startSeed: Pick<StartSeedSource, 'seed' | 'load' | 'subscribe'>;
  readonly controller: PlayController;
  readonly music: MusicPlayer;
  readonly fullScreen: WindowFullScreen;
  readonly chrome: PlaybackChrome;
  /** Ends when the playback is taken down. */
  readonly signal: AbortSignal;
  /** What the renderer reads of the time line: the studio's, once the play is loaded. */
  readonly timing: PlayerTiming;
  /** The loaded skin of an environment a HUD part draws with; null where the first skin's serves. */
  skinOf(environment: SkinEnvironment): SkinSource | null;
  readonly rendererSettings: RendererSettings;
  /** The playback that is loaded; null before and after. */
  loaded: Loaded | null;
  /** The volumes now (the player's changes, and those made elsewhere). */
  volume: VolumeSettings;
  /** What the playback's look reads now: the project's look (the intro skip, what of the beatmap is left out) and the settings' audio offset. */
  look: PlaybackPrefs;
  disposed: boolean;
  /** Sets the volumes on the output, the music and (once loaded) the effects. */
  applyVolumes(): void;
  /** Where the playback is, for one reloaded in its place. */
  here(): Resume;
  /** Leaves the playback (after asking whether it may be left); see `onExit` for the arguments. */
  exit(show?: ProjectPlay, importTokens?: readonly string[]): void;
  /** Whatever the user does may change the picture. */
  wake(): void;
  /** Takes the settings a layout preset gives (see `mountPlayback`). */
  applyPrefs(next: Prefs): void;
  /** The options the playback is loaded with: the project's look and Auto play, the settings' audio offset. */
  wanted(): PlaybackOptions;
  /** Auto's options changed: the project's Auto play. */
  changeAuto(auto: AutoSettings): void;
  dragAuto(auto: AutoSettings | null): void;
  /** Auto's mods were applied in the studio: the project's, as a step of its own. */
  changeAutoMods(auto: AutoSettings): void;
  /**
   * The studio opened (`open`) or closed. The picture is the project's either way, so nothing
   * is loaded again for the view; when it opens, the skins that cannot be read are seen to
   * (`ProjectSkins.settle`).
   */
  syncLook(open: boolean): void;
  /** The skins of the project that cannot be read. */
  readonly skins: ProjectSkins;
  /** Shows that the playback could not load. */
  fail(error: unknown): void;
}
