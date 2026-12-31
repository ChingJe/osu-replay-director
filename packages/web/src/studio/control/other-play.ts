import type { ReplayInfo, ReplayPlay } from '@ord/core';
import type { OtherPlay, PlayFacts } from '@ord/core/edit';
import type { ExportJobSource } from '../../export/build-job.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { PlaybackSession } from '../../playback/session.ts';

/** What the studio reads of the run of a play and of what is known of it. */
export type PlayRun = Pick<
  PlaybackSession,
  'events' | 'widgetFeed' | 'widgetSources' | 'result' | 'record' | 'standardisedScores'
>;

/** A play besides the first, loaded for the studio of a project that has it. */
export interface OtherPlayLoaded {
  readonly play: OtherPlay;
  readonly replay: ReplayPlay;
  readonly info: ReplayInfo;
  readonly player: string;
  readonly facts: PlayFacts;
  readonly parts: PlayParts;
  readonly session: PlayRun;
  readonly source: ExportJobSource;
}

/** The second play, by the name its folder and tracks have, and what asks for another in its place. */
export interface ChangeableOpponent {
  readonly name: string;
  change(): void;
}
