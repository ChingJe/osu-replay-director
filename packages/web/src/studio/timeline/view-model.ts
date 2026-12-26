/**
 * What the timeline's views are drawn from: the project's time line and the view's own state (the
 * zoom, the selection, what is being renamed, which keyframe rows are open), worked out by the
 * timeline once per drawing.
 */

import type { CardPlaceJudge, UnsetScoresFrom } from '@ord/core';
import type { PlayFacts, SceneClip } from '@ord/core/edit';
import type { MediaSource } from '../media/media-status.ts';
import type { TimelineSelection } from '../../project/studio-state.ts';
import type { PointSelection } from './audio-view.ts';
import type { KeyViewModel } from './key-view.ts';
import type { OpenKeys } from './model.ts';
import type { MarkerKind } from '../../playback/timeline-markers.ts';
import type { LaneMarker } from './marker-lane.ts';
import type { Span } from './regions.ts';
import type { PendingBlockView } from './pending-view.ts';

/** What is marked on the marker lane, in video time. */
export interface LaneMarks {
  /** The markers of the kinds shown. */
  readonly markers: readonly LaneMarker[];
  /** How many markers there are of each kind (shown or not). */
  readonly counts: Readonly<Record<MarkerKind, number>>;
  /** The kinds shown. */
  readonly shown: ReadonlySet<MarkerKind>;
  readonly breaks: readonly Span[];
  readonly fail: number | null;
  readonly black: readonly Span[];
  readonly multi: readonly Span[];
}

/** What a drag of a track's or a folder's grip marks in the track list (drawn with the rows). */
export interface ReorderMarks {
  /** The ids of the dragged tracks and folders; their rows, and their keyframe rows, dim. */
  readonly dragged: ReadonlySet<string>;
  /** The folder the drop would join (or the track it would go onto); its rows light up. */
  readonly lit: { readonly id: string; readonly onto: boolean } | null;
}

export interface ViewModel extends KeyViewModel {
  readonly facts: Readonly<PlayFacts>;
  /** The tracks whose keyframe rows are shown. */
  readonly open: OpenKeys;
  /** The volume point selected; null for none. */
  readonly pointSel: PointSelection | null;
  /** The video's length, ms (the lanes are a little longer). */
  readonly end: number;
  /** The video times on screen, with a screen's width around them (the ruler is drawn for it). */
  readonly visible: Span;
  /** The natural length and the end of the entrance of the style a card clip is drawn in; null for none. */
  readonly sceneTiming: (clip: SceneClip) => { natural: number; settle: number } | null;
  /** The length a card clip's card is timed by (`cardTimedLength`). */
  readonly timedLength: (clip: SceneClip) => number;
  /** Whether a card draws the play's place (false only when known): a card that draws none has no board mark. */
  readonly drawsPlace: CardPlaceJudge | undefined;
  /** What a leaderboard nobody chose a source for lists. */
  readonly unsetScoresFrom: UnsetScoresFrom;
  /** The library's files: which are missing and how long they play. */
  readonly media: MediaSource;
  readonly selection: TimelineSelection;
  /** The clips a timeline action on the selection carries along (linked, not selected): outlined. */
  readonly follow: ReadonlySet<string>;
  /** The clips a drag in progress has moved or trimmed from where the project has them. */
  readonly moving: ReadonlySet<string>;
  /** The group whose row the pointer is over; null for none. */
  readonly hotGroup: string | null;
  readonly renaming: string | null;
  readonly marks: LaneMarks;
  readonly inOut: { in: number | null; out: number | null };
  /** Tracks soloed in the preview. */
  readonly solo: ReadonlySet<string>;
  /** A transition is dragged over the timeline: the places it may go are drawn. */
  readonly zones: boolean;
  /** A track or a folder is dragged in the track list: what dims and what lights up; null for no such drag. */
  readonly reorder: ReorderMarks | null;
  /** The places held for files that are being imported (not clips of the project). */
  readonly pending: readonly PendingBlockView[];
}
