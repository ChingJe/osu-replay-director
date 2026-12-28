import type { ReplayInfo, ReplayPlay } from '@ord/core';
import type { OtherPlay, PlayFacts } from '@ord/core/edit';
import type { ExportPlay } from '../../export/export-play.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';

/** A play besides the first, loaded for the studio of a project that has it. */
export interface OtherPlayLoaded {
  readonly play: OtherPlay;
  readonly replay: ReplayPlay;
  readonly player: string;
  readonly facts: PlayFacts;
  readonly loaded: ExportPlay & { readonly replayInfo: ReplayInfo };
  readonly feed: WidgetFeed;
}
