/** The data a thumbnail shows (the project's own play) and the pictures that go with it. */

import type { ThumbnailFacts } from '@ord/core';

/** The thumbnail's data, and the pictures it shows. */
export interface SourceData {
  readonly facts: ThumbnailFacts;
  /** The beatmap's background (`ord://`); null without one. */
  readonly backgroundUrl: string | null;
  /** The player's avatar; null draws their initials. */
  readonly avatarUrl: string | null;
  /** What the data is of, in words ("Sample Player — Song [Insane]"). */
  readonly label: string;
}
