import type { PlaybackFacts } from '../play/playback-types.ts';
import type { LibraryFacts } from '../shell/screen/library-types.ts';
import type { StudioFacts } from '../studio/studio-facts.ts';
import type { IconName } from '../ui/icons.ts';
import type { Side } from './placing.ts';
import type { TargetName } from './targets.ts';

/** What the screens show now: the steps are judged by this, not by what was pressed. */
export type Facts = (LibraryFacts | PlaybackFacts) & {
  /** The `data-dialog` name of the dialog on top; null when none is open. */
  readonly dialog: string | null;
  /** How many times `Export` was pressed in the export window. */
  readonly exports: number;
  /** The `data-select` or `data-list` name of the list that is open; null when none is. */
  readonly list: string | null;
  /** The system's window to choose a file is open. */
  readonly choosingFile: boolean;
};

export type Screen = Facts['screen'];

/** What a card says and points at. Names of controls are in backquotes. */
export interface Card {
  readonly text: string;
  /** The icon on the first control named, which may be all that a narrow window shows of it. */
  readonly icon?: IconName;
  readonly target: TargetName;
  /**
   * The side the card is on, when the best place would cover names the step is about or be far
   * away; `corner` is at the top right.
   */
  readonly side?: Side;
  /** The other way to do the step, pointed at as well. */
  readonly also?: { readonly target: TargetName; readonly text: string };
}

export interface Step {
  readonly id: string;
  readonly screen: Screen;
  /** The dialog the step is in once it is open. */
  readonly dialog?: string;
  /** The step in the list of the tutorial's steps. */
  readonly line: string;
  /** It needs the undo history of the step before, so a new practice opens at that one. */
  readonly needsHistory?: true;
  /** `then`: the facts when the step began. */
  done(now: Facts, then: Facts): boolean;
  /** `shown` tells whether a target is on the page: what is in a closed menu or tab is not. */
  card(now: Facts, shown: (target: TargetName) => boolean): Card;
}

export interface Tour {
  readonly id: string;
  readonly name: string;
  /** Where its first step is: in the library, or in the studio on a sample replay. */
  readonly opens: 'library' | 'studio';
  /** What the card says once every step is done. */
  readonly finished: readonly string[];
  readonly steps: readonly Step[];
}

/** What the studio shows; null while it is not the screen. */
export const studioOf = (facts: Facts): StudioFacts | null =>
  facts.screen === 'library' ? null : facts.studio;
