import type { PlaybackFacts } from '../play/playback-types.ts';
import type { LibraryFacts } from '../shell/screen/library-types.ts';
import type { IconName } from '../ui/icons.ts';
import type { Side } from './placing.ts';
import type { TargetName } from './targets.ts';

/** What the screens show now: the steps are judged by this, not by what was pressed. */
export type Facts = (LibraryFacts | PlaybackFacts) & {
  /** The `data-dialog` name of the dialog on top; null when none is open. */
  readonly dialog: string | null;
  /** How many times `Export` was pressed in the export window. */
  readonly exports: number;
};

export type Screen = Facts['screen'];

/** What a card says and points at. Names of controls are in backquotes. */
export interface Card {
  readonly text: string;
  /** The icon on the first control named, which may be all that a narrow window shows of it. */
  readonly icon?: IconName;
  readonly target: TargetName;
  /** The side the card is on, when the best place would cover names the step is about. */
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
  /** `then`: the facts when the step began. */
  done(now: Facts, then: Facts): boolean;
  /** `shown` tells whether a target can be seen now: what is in a closed menu or tab cannot. */
  card(now: Facts, shown: (target: TargetName) => boolean): Card;
}

export interface Tour {
  readonly id: string;
  readonly name: string;
  readonly steps: readonly Step[];
}
