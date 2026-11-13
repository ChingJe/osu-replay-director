/**
 * The panel's rows for a clip that reads the replay (a playfield, or an element of a type that
 * does): which range of the replay it shows, as a media clip shows a range of its file, a "Replay
 * in" that slips it, and for an element the choice between the replay and its result.
 */

import type { PlacedElement } from '@ord/core';
import { clipDuration, readsReplay, replayInPoint, REPLAY_ELEMENT_TYPES } from '@ord/core/edit';
import type { ClipPlace, TimelineEdit } from '@ord/core/edit';
import { formRow, numberField } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { formatTenths } from '../../ui/time-format.ts';
import type { PanelContext } from './context.ts';
import { note } from './parts.ts';

type VideoPlace = Extract<ClipPlace, { kind: 'video' }>;

/** Whether `element` is of a type that can read the replay. */
export function readsReplayType(element: Readonly<PlacedElement>): boolean {
  return REPLAY_ELEMENT_TYPES.includes(element.type);
}

/** The rows for the range of the replay `place`'s clip reads: the note and the slip. */
function rangeRows(ctx: PanelContext, place: VideoPlace): HTMLElement[] {
  const { state } = ctx;
  const clip = place.clip;
  if (!readsReplay(clip)) return [];
  const rate = state.timeline.clockRate;
  const from = replayInPoint(clip);
  const to = from + clipDuration(clip, rate) * rate;
  const slip = (seconds: number): TimelineEdit => ({
    op: 'setClip',
    clip: clip.id,
    patch: { inPoint: Math.round(seconds * 1000) },
    alone: false,
  });
  return [
    note(
      `Shows ${formatTenths(from)} – ${formatTenths(to)} of the replay. Dragging an edge or splitting keeps the replay in step with the clip.`,
    ),
    formRow(
      'Replay in',
      numberField({
        value: from / 1000,
        name: 'clip-in-point',
        unit: 's',
        step: 0.1,
        scrub: {
          perPixel: ctx.frameMs / 1000,
          min: state.timeline.playExtent.start / 1000,
          decimals: 3,
          live: (seconds) => state.previewEdit(slip(seconds)),
          end: () => {
            state.finish('Replay in of the clip');
          },
          cancel: () => state.cancel(),
        },
        onCommit: (seconds) => state.edit(slip(seconds)),
      }),
    ),
  ];
}

/**
 * The "Source" rows of an element clip that can read the replay: Replay or Result, then the
 * range when it reads the replay. No rows for an element that reads nothing of it.
 */
export function elementSourceRows(
  ctx: PanelContext,
  place: VideoPlace,
  element: Readonly<PlacedElement>,
): HTMLElement[] {
  const clip = place.clip;
  if (clip.kind !== 'element' || !readsReplayType(element)) return [];
  const { state } = ctx;
  const select = formRow(
    'Source',
    new Select<'replay' | 'result'>({
      label: 'What the clip shows',
      name: 'clip-source',
      small: true,
      options: [
        { value: 'replay', label: 'Replay' },
        { value: 'result', label: 'Result' },
      ],
      value: clip.replay === null ? 'result' : 'replay',
      onChange: (source) =>
        state.edit({ op: 'setClip', clip: clip.id, patch: { source }, alone: false }),
    }).element,
  );
  return clip.replay === null
    ? [select, note("Shows the replay's result: the final score, the standings after the play.")]
    : [select, ...rangeRows(ctx, place)];
}

/** The range rows of a playfield clip. */
export function playfieldSourceRows(ctx: PanelContext, place: VideoPlace): HTMLElement[] {
  return rangeRows(ctx, place);
}
