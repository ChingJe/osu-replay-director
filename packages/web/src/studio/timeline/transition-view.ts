/**
 * Transitions on the timeline: a block over the window of each, on its track's lane, saying what
 * it is (XD for a Cross Dissolve, DIP for a Dip to Black) and how long it plays, with stripes
 * over the part that shows a held frame because the clip has no more source there. The same
 * words are what the Inspector says about them.
 */

import { trackTransitions } from '@ord/core/edit';
import type {
  EditTimeline,
  TransitionAlign,
  TransitionKind,
  TransitionWindow,
  VideoClip,
  VideoTrack,
} from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { TimeAxis } from './axis.ts';
import { clipName } from './labels.ts';
import type { ElementNames } from './labels.ts';
import { trackLabel } from './model.ts';
import { place } from './view-parts.ts';

/** Under this width (px) a block has no length handles: there is no room for them beside the trim bands. */
const NARROW_BLOCK_PX = 24;

/** What each kind is called. */
export const TRANSITION_NAMES: Readonly<Record<TransitionKind, string>> = {
  crossDissolve: 'Cross Dissolve',
  dipToBlack: 'Dip to Black',
};

/** The short tag a block carries. */
export const TRANSITION_TAGS: Readonly<Record<TransitionKind, string>> = {
  crossDissolve: 'XD',
  dipToBlack: 'DIP',
};

/** What each alignment on a cut is called. */
export const ALIGN_LABELS: Readonly<Record<TransitionAlign, string>> = {
  end: 'End at cut',
  center: 'Center at cut',
  start: 'Start at cut',
};

/** What a transition is on, in words: "cut in Playfield", "start of Beatmap card". */
export function transitionPlace(
  window: Readonly<TransitionWindow>,
  trackName: string,
  elements: ElementNames,
): string {
  const { at } = window.transition;
  if (at.edge === 'join') return `cut in ${trackName}`;
  const clip = window.left ?? window.right;
  return `${at.edge} of ${clip === null ? 'clip' : clipName(clip, elements)}`;
}

/** The name of the video track at `index`: its own, or V1, V2… */
export function videoTrackName(track: Readonly<VideoTrack>, index: number): string {
  return track.name === '' ? trackLabel('video', index) : track.name;
}

/** A length in seconds to the hundredth: `0.40 s`. */
export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

/** What a clip has no more of past (or before) its range, for the words of a held frame. */
function sourceOf(clip: Readonly<VideoClip> | null): string {
  if (clip === null) return 'clip';
  if (clip.kind === 'scene') return 'card';
  if (clip.kind === 'fail') return 'failure effect';
  return 'replay';
}

/**
 * The words about the frames a transition holds: one line for each side that has no source left,
 * `Holds the last frame for 0.40 s · the replay has nothing after`. Empty when nothing is held.
 */
export function heldNotes(window: Readonly<TransitionWindow>): string[] {
  const notes: string[] = [];
  if (window.held.left > 0) {
    notes.push(
      `Holds the last frame for ${seconds(window.held.left)} · the ${sourceOf(window.left)} has nothing after`,
    );
  }
  if (window.held.right > 0) {
    notes.push(
      `Holds the first frame for ${seconds(window.held.right)} · the ${sourceOf(window.right)} has nothing before`,
    );
  }
  return notes;
}

/** The windows of `track`'s transitions on `timeline`. */
export function windowsOf(
  timeline: Readonly<EditTimeline>,
  track: Readonly<VideoTrack>,
  frameMs: number,
): TransitionWindow[] {
  return trackTransitions(track, timeline.clockRate, frameMs, timeline.playExtent);
}

/** The window of the transition `id` on any video track of `timeline`, with its track; null when there is none. */
export function findWindow(
  timeline: Readonly<EditTimeline>,
  id: string,
  frameMs: number,
): { track: VideoTrack; trackIndex: number; window: TransitionWindow } | null {
  for (const [trackIndex, track] of timeline.video.entries()) {
    if (!track.transitions.some((transition) => transition.id === id)) continue;
    const window = windowsOf(timeline, track, frameMs).find((w) => w.transition.id === id);
    if (window !== undefined) return { track, trackIndex, window };
  }
  return null;
}

/** What a block of the lane says when the pointer rests on it. */
export function transitionTip(window: Readonly<TransitionWindow>): string {
  const { transition } = window;
  const length = window.end - window.start;
  return [
    `${TRANSITION_NAMES[transition.kind]} · ${seconds(length)}`,
    window.shortened ? `shortened from ${seconds(transition.durationMs)}` : null,
    ...heldNotes(window),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

/** The blocks of `track`'s transitions, to put on its lane over the clips. */
export function transitionNodes(
  timeline: Readonly<EditTimeline>,
  track: Readonly<VideoTrack>,
  axis: TimeAxis,
  frameMs: number,
  selected: string | null,
): HTMLElement[] {
  return windowsOf(timeline, track, frameMs).map((window) => {
    const { transition } = window;
    const node = place(
      el('div', {
        class: `tl-transition tl-transition--${transition.kind === 'crossDissolve' ? 'xd' : 'dip'}`,
        attrs: {
          'data-transition': transition.id,
          'data-transition-kind': transition.kind,
          'aria-selected': String(selected === transition.id),
          'data-plays': String(window.plays),
          'data-shortened': String(window.shortened),
          'data-held': String(window.held.left + window.held.right),
          'data-tip': transitionTip(window),
        },
      }),
      axis.x(window.start),
      axis.x(window.end) - axis.x(window.start),
    );
    node.dataset.narrow = String(axis.x(window.end) - axis.x(window.start) < NARROW_BLOCK_PX);
    // Stripes over what is held: after the cut for the clip before it, before the cut for the one after.
    const stripe = (from: number, to: number): HTMLElement =>
      place(
        el('i', { class: 'tl-transition__held', attrs: { 'data-held-stripe': 'true' } }),
        axis.x(from) - axis.x(window.start),
        axis.x(to) - axis.x(from),
      );
    if (window.held.left > 0) node.append(stripe(window.cut, window.cut + window.held.left));
    if (window.held.right > 0) node.append(stripe(window.cut - window.held.right, window.cut));
    // The edge away from the cut changes the length (a centered one has both, and they mirror).
    const { at } = transition;
    const align = at.edge === 'join' ? at.align : null;
    const sides = [
      at.edge === 'end' || align === 'end' || align === 'center' ? 'left' : null,
      at.edge === 'start' || align === 'start' || align === 'center' ? 'right' : null,
    ];
    for (const side of sides) {
      if (side === null) continue;
      node.append(
        el('i', {
          class: `tl-transition__handle tl-transition__handle--${side}`,
          attrs: { 'data-transition-handle': side },
        }),
      );
    }
    node.append(
      el('span', { class: 'tl-transition__label' }, [
        el('b', { text: TRANSITION_TAGS[transition.kind] }),
        el('span', { text: seconds(window.end - window.start) }),
        window.shortened ? el('em', { text: 'shortened' }) : null,
      ]),
    );
    return node;
  });
}
