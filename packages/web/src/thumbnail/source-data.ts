/** The data a thumbnail shows (the project's own play) and the pictures that go with it. */

import type { ThumbnailFacts } from '@ord/core';

/** The thumbnail's data, and the pictures it shows. */
export interface SourceData {
  readonly facts: ThumbnailFacts;
  /** The beatmap's background (`ord://`); null without one. */
  readonly backgroundUrl: string | null;
  /** The player's avatar; null draws their initials. */
  readonly avatarUrl: string | null;
  /** Only what the beatmap and the replay's header say: the play's own data could not be made. */
  readonly partial?: true;
  /** What the data is of, in words ("Sample Player — Song [Insane]"). */
  readonly label: string;
}

/** The kinds of picture a thumbnail shows. */
export const THUMBNAIL_PICTURE_TYPES = ['png', 'jpeg', 'webp'] as const;

/** What a thumbnail shows before its data is read, or without it. */
export const NO_FACTS: ThumbnailFacts = Object.freeze({
  values: {},
  status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
});
