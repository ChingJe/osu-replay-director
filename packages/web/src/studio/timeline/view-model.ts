/**
 * What the timeline's views are drawn from: the project's time line and the view's own state (the
 * zoom, the selection, what is being renamed, which keyframe rows are open), worked out by the
 * timeline once per drawing.
 */

import type { PlayFacts } from '@ord/core/edit';
import type { MediaSource } from '../media/media-status.ts';
import type { TimelineSelection } from '../../project/studio-state.ts';
import type { PointSelection } from './audio-view.ts';
import type { ElementNames } from './labels.ts';
import type { KeyViewModel } from './key-view.ts';
import type { OpenKeys } from './model.ts';
import type { Span } from './regions.ts';

/** What is marked on the marker lane, in video time. */
export interface LaneMarks {
  readonly misses: readonly number[];
  readonly breaks: readonly Span[];
  readonly fail: number | null;
  readonly black: readonly Span[];
  readonly multi: readonly Span[];
}

export interface ViewModel extends KeyViewModel {
  readonly facts: Readonly<PlayFacts>;
  /** The tracks and groups whose keyframe rows are shown. */
  readonly open: OpenKeys;
  /** The volume point selected; null for none. */
  readonly pointSel: PointSelection | null;
  /** The video's length, ms (the lanes are a little longer). */
  readonly end: number;
  /** The video times on screen, with a screen's width around them (the ruler is drawn for it). */
  readonly visible: Span;
  readonly elements: ElementNames;
  /** The library's files: which are missing and how long they play. */
  readonly media: MediaSource;
  readonly selection: TimelineSelection;
  readonly renaming: string | null;
  /** The clip whose card join was just dragged longer or shorter, which can be made the default (see `join-view.ts`); null for none. */
  readonly defaultOffer: string | null;
  readonly marks: LaneMarks;
  readonly inOut: { in: number | null; out: number | null };
  /** Tracks soloed in the preview. */
  readonly solo: ReadonlySet<string>;
}
