/**
 * What the studio is given by the player that opens it (`StudioConfig`) and what it uses of the
 * playback controller (`StudioController`).
 */

import type { LayoutRect, ReplayInfo } from '@ord/core';
import type { PlaysFacts } from '@ord/core/edit';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import type { StartSeedSource } from '../../layout-presets/start-seed-source.ts';
import type { ControlledSession, TransportDelegate } from '../../playback/transport.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { MarkersContent } from '../../playback/timeline-markers.ts';
import type { PlaybackSession } from '../../playback/session.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { TimelineRange } from '../../playback/timeline-range.ts';
import type { ToastKind } from '../../messages.ts';
import type { StudioLayoutPrefs } from '../../prefs/studio-layout-prefs.ts';
import type { BeatmapVideoFile } from '../../assets/beatmap-video-import.ts';
import type { PlayScenesCache } from '../preview/play-scenes.ts';
import type { ProjectFile } from '../versions/file-host.ts';
import type { ChangeableOpponent, OtherPlayLoaded } from './other-play.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { ThumbnailHost } from '../workspace/workspaces.ts';

/** The beatmap's breaks, beatmap ms. */
export interface PlaySpan {
  readonly start: number;
  readonly end: number;
}

/** What the studio uses of the playback controller. */
export interface StudioController {
  readonly current: {
    readonly session: ControlledSession &
      Pick<
        PlaybackSession,
        'events' | 'widgetFeed' | 'widgetSources' | 'result' | 'record' | 'standardisedScores'
      >;
    readonly renderer: {
      setHudShown(shown: boolean, scenes?: boolean): void;
      /** The lines of the text of the look `key` as drawn, in its own coordinates; null for none. */
      textLines(key: string, onCard: boolean): LayoutRect[] | null;
    };
  } | null;
  readonly speed: number;
  scrubStart(): void;
  scrub(time: number): void;
  scrubEnd(): void;
  scrubTakeBack(): void;
  /** Pauses and moves the playback to beatmap time `time`. */
  seekTo(time: number): void;
  playPause(): void;
  readonly playing: boolean;
  /** The studio's preview takes the commands and the frame loop while it is open (null gives them back). */
  setDelegate(delegate: TransportDelegate | null): void;
  /** Pauses the playback and moves it to beatmap time `time`, whoever has the commands. */
  moveSessionTo(time: number): void;
  wake(): void;
  pause(): void;
}

export interface StudioConfig {
  /** The playback screen, marked `data-studio` while the studio is open; the panels go in it. */
  readonly screen: HTMLElement;
  /** What the picture is in (the monitor's layer goes over it). */
  readonly view: HTMLElement;
  /** The element the renderer's canvas is in. */
  readonly stage: HTMLElement;
  readonly state: StudioState;
  readonly controller: StudioController;
  /** The play's scene data (the preview and the thumbnail draw the scenes from it); the studio destroys it with itself. */
  readonly scenes: PlayScenesCache;
  /** Draws the project as it is now (the renderer takes its layout). */
  redraw(): void;
  /** The boxes of the elements as drawn now, reference pixels; empty before the picture loads. */
  boxes(): ReadonlyMap<string, LayoutRect>;
  readonly range: TimelineRange;
  /** The facts of the plays: their extents, the rate and the song. */
  readonly facts: PlaysFacts;
  /** The first play's replay; null for Auto. */
  readonly replay: ReplayInfo | null;
  /** The project's other plays, each loaded whole. */
  readonly others: readonly OtherPlayLoaded[];
  /** Null in a project of one play. */
  readonly opponent: ChangeableOpponent | null;
  /** What the playback's sessions are made from now (the preview draws the same play). */
  parts(): PlayParts;
  /** The project's frame length, ms. */
  frameMs(): number;
  /** The address of the beatmap's song (for its waveform); null when the set has none. */
  readonly songUrl: string | null;
  /** The beatmap's video (the Media tab's Project section offers it). */
  readonly beatmapVideo: BeatmapVideoFile;
  readonly markers: MarkersContent;
  readonly breaks: readonly PlaySpan[];
  toast(message: string, kind?: ToastKind): void;
  /** The studio opened or closed (the picture's area changed). */
  onToggle(open: boolean): void;
  /** The user's layout presets. */
  readonly layoutPresets: LayoutPresetLibrary;
  /**
   * What a new project starts with now: the player's, whose read of the layout preset chosen the
   * project's start shares.
   */
  readonly startSeed: Pick<StartSeedSource, 'seed' | 'load' | 'subscribe'>;
  /** The player's settings now. */
  prefs(): Prefs;
  /** Keeps `percent` as the studio's listening volume (what the preview plays at; a machine setting). */
  setListenVolume(percent: number): void;
  /** Applies settings a layout preset gives (the skin, the gameplay look, Auto, the export). */
  applyPrefs(next: Prefs): void;
  /** Opens the settings at the page that has `page`: ffmpeg's row (`video`), the osu! API (`api`). */
  openSettings(page: 'video' | 'api'): void;
  /** Where the thumbnail's data comes from. */
  readonly thumbnail: ThumbnailHost;
  /** How the user sized the panels, and the place to keep a new size. */
  readonly layout: { readonly prefs: StudioLayoutPrefs; save(layout: StudioLayoutPrefs): void };
  /** Leaves the player for the library's Projects tab, on this play's versions. */
  showInProjects(): void;
  /** Asks for a replay to compare the play with; absent: it cannot be compared (Auto's). */
  readonly compare?: () => void;
  /** Leaves the player for the library, which imports the files `tokens` name (a replay dropped on the studio). */
  showInLibrary(tokens: readonly string[]): void;
  /** The project's file: what the header says of it, and writing it at once (Ctrl+S). */
  readonly file: ProjectFile;
}
