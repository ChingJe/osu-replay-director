/** The types of the library screen: what it is mounted with and what it gives back. */

import type { LibraryLocation } from '@ord/core';
import type { IndexedReplay } from '../../library/library-index.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { ScreenState } from './library-state.ts';

export interface PlayRequest {
  readonly setId: string;
  /** `.osu` file name inside the set folder. */
  readonly filename: string;
  /** "Artist - Title [Version]", for the playback's title while it loads. */
  readonly title: string;
  /** The difficulty's MD5 (lower-case hex). */
  readonly beatmapMd5: string;
  /** The id of the project to open; undefined opens the version the play opens with. */
  readonly projectId: string | undefined;
  /** Whether the playback opens with the studio open. */
  readonly openStudio: boolean;
  /** Whether the studio opens with the question what a new vertical version starts from. */
  readonly newVertical: boolean;
  /** The replay to play; null plays Auto. */
  readonly replay: IndexedReplay['info'] | null;
}

/** Where the user was on the screen, to come back to after a playback: its whole state. */
export type LibraryPosition = ScreenState;

export interface LibraryViewOptions {
  readonly prefs: Prefs;
  /** Where the user was when the screen was last shown; null the first time. */
  readonly position: LibraryPosition | null;
  /** The screen is taken down (a playback starts): where the user was, to give back later. */
  onLeave(position: LibraryPosition): void;
  onPrefsChange(prefs: Prefs): void;
  onPlay(request: PlayRequest): void;
  /** Files (named by tokens) to import as the screen opens: what was dropped on the studio that belongs here. */
  readonly importTokens?: readonly string[] | undefined;
}

/** The part of the position that says what is chosen: the rest is as the library opens. */
export type LibraryPlace = Pick<ScreenState, 'tab' | 'selection' | 'replayId'>;

export interface LibraryFacts {
  readonly screen: 'library';
  /** Its lists are shown. */
  readonly ready: boolean;
  readonly tab: ScreenState['tab'];
  /** How many times the user selected a beatmap or a replay. */
  readonly choices: number;
}

/** The library screen on the page. */
export interface MountedLibrary {
  /** Takes it down. */
  dispose(): void;
  /** The prefs were changed elsewhere (the settings): shown at once. */
  setPrefs(prefs: Prefs): void;
  /** The library is about to move: the screen stops reading its files. */
  prepareMove(): void;
  /** The move ended (`location` is the new one, null when it failed): the lists are read again. */
  moved(location: LibraryLocation | null): void;
  /** Shows `card` in the corner at the bottom right, where the lists leave room for it; null takes it away. */
  setCard(card: HTMLElement | null): void;
  facts(): LibraryFacts;
  place(): LibraryPlace;
}
