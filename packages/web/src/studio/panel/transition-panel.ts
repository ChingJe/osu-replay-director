/**
 * The property panel of a selected transition: what it is and where, its kind, length and (on a
 * cut) alignment, what it plays and holds, and Play across it and Delete. Every change is one step
 * of the history (a drag of the length is one step, as the other fields').
 */

import { TRANSITION_LIMITS } from '@ord/core/edit';
import type { TransitionAlign, TransitionKind, VideoClip } from '@ord/core/edit';
import { Select } from '../../ui/select.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import { formatTenths } from '../../ui/time-format.ts';
import { clipName } from '../timeline/labels.ts';
import { trackLabel } from '../timeline/model.ts';
import { findWindow, heldNotes, seconds, TRANSITION_NAMES } from '../timeline/transition-view.ts';
import type { PanelContext } from './context.ts';
import { actions, button, head, infoRow, note } from './parts.ts';

const ALIGN_LABELS: Readonly<Record<TransitionAlign, string>> = {
  end: 'End at cut',
  center: 'Center at cut',
  start: 'Start at cut',
};

/** A video time to the hundredth of a second: `0:37.50`. */
function clock(ms: number): string {
  const centis = Math.round(Math.max(0, ms) / 10);
  const minutes = Math.floor(centis / 6000);
  const rest = centis % 6000;
  return `${minutes}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`;
}

/** What the transition is on, in words: "cut in Playfield", "start of Beatmap card". */
function placeText(
  ctx: PanelContext,
  at: Readonly<{ edge: 'start' | 'end' | 'join' }>,
  clips: readonly (VideoClip | null)[],
  trackName: string,
): string {
  const named = (clip: VideoClip | null): string =>
    clip === null ? '' : clipName(clip, ctx.elements);
  if (at.edge === 'join') return `cut in ${trackName}`;
  return `${at.edge} of ${named(clips[0] ?? null)}`;
}

/** The panel of the selected transition (nothing when it is gone). */
export function transitionPanel(ctx: PanelContext): HTMLElement[] {
  const { state } = ctx;
  const id = state.selected.transition;
  if (id === null) return [];
  const found = findWindow(state.timeline, id, ctx.frameMs);
  if (found === null) return [];
  const { track, trackIndex, window } = found;
  const { transition } = window;
  const trackName = track.name === '' ? trackLabel('video', trackIndex) : track.name;
  const where = placeText(ctx, transition.at, [window.left ?? window.right], trackName);
  const length = window.end - window.start;

  const kind = formRow(
    'Type',
    new Select<TransitionKind>({
      label: 'Type of transition',
      name: 'transition-kind',
      small: true,
      options: [
        { value: 'crossDissolve', label: TRANSITION_NAMES.crossDissolve },
        { value: 'dipToBlack', label: TRANSITION_NAMES.dipToBlack },
      ],
      value: transition.kind,
      onChange: (next) =>
        state.edit({ op: 'setTransition', transition: id, patch: { kind: next } }),
    }).element,
  );
  const duration = formRow(
    'Duration',
    numberField({
      value: transition.durationMs / 1000,
      name: 'transition-duration',
      unit: 's',
      scrub: {
        perPixel: ctx.frameMs / 1000,
        min: TRANSITION_LIMITS.min / 1000,
        max: TRANSITION_LIMITS.max / 1000,
        decimals: 2,
        live: (shown) =>
          state.previewEdit({
            op: 'setTransition',
            transition: id,
            patch: { durationMs: Math.round(shown * 1000) },
          }),
        end: () => {
          state.finish('Change transition length');
        },
        cancel: () => state.cancel(),
      },
      onCommit: (shown) =>
        state.edit({
          op: 'setTransition',
          transition: id,
          patch: {
            durationMs: Math.min(
              TRANSITION_LIMITS.max,
              Math.max(TRANSITION_LIMITS.min, Math.round(shown * 1000)),
            ),
          },
        }),
    }),
  );
  const rows: HTMLElement[] = [
    head(
      TRANSITION_NAMES[transition.kind],
      `${where} · V${trackIndex + 1} · ${clock(window.start)} – ${clock(window.end)}`,
    ),
    kind,
    duration,
  ];
  if (transition.at.edge === 'join') {
    rows.push(
      formRow(
        'Alignment',
        new Select<TransitionAlign>({
          label: 'Alignment at the cut',
          name: 'transition-align',
          small: true,
          options: (['end', 'center', 'start'] as const).map((value) => ({
            value,
            label: ALIGN_LABELS[value],
          })),
          value: transition.at.align,
          onChange: (align) =>
            state.edit({ op: 'setTransition', transition: id, patch: { align } }),
        }).element,
      ),
    );
  }
  rows.push(
    infoRow(
      'Plays',
      `${seconds(length)} · ${formatTenths(window.start)} to ${formatTenths(window.end)}`,
    ),
  );
  if (!window.plays) {
    rows.push(
      note('It does not play: it is under two frames long, or a clip it is on is disabled.'),
    );
  } else if (window.shortened) {
    rows.push(
      note(
        `Shortened from ${seconds(transition.durationMs)}: a clip is too short to hold the whole of it.`,
      ),
    );
  }
  for (const line of heldNotes(window)) rows.push(note(line));
  rows.push(
    note(
      transition.kind === 'dipToBlack'
        ? 'Covers this track and every track below it.'
        : transition.at.edge === 'join'
          ? 'Mixes the clip before the cut into the one after it.'
          : 'Fades this clip in or out into what is under it.',
    ),
    actions(
      button('Play across it', 'transition-play', () => {
        ctx.seek(Math.max(0, window.start - 1000));
        ctx.play();
      }),
      button(
        'Delete',
        'transition-delete',
        () => {
          if (state.edit({ op: 'removeTransition', transition: id }).ok) state.select({});
        },
        'danger',
      ),
    ),
  );
  return rows;
}
