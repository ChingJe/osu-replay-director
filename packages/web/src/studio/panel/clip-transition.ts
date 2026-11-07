/**
 * The panel's rows for the transition into a gameplay clip (at a cut between two plays): its
 * kind, its length or fast-forward speed, how long it plays in the end (the clips around the cut
 * can shorten it) and what it does.
 */

import { effectiveTransition, joinKind } from '@ord/core/edit';
import type { ClipPlace, Transition } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { Select } from '../../ui/select.ts';
import { formRow, numberField } from '../options-form.ts';
import { TRANSITION_INFO, joinLabel } from '../timeline/labels.ts';
import type { PanelContext } from './context.ts';

const TRANSITION_KINDS: readonly Transition['kind'][] = [
  'cut',
  'fade',
  'crossfade',
  'fastForward',
  'timeJump',
];

/** The transition `kind` with the length of `from` when it has one (the defaults otherwise). */
function transitionOfKind(kind: Transition['kind'], from: Transition): Transition {
  const duration =
    'durationMs' in from
      ? from.durationMs
      : kind === 'timeJump'
        ? 1500
        : kind === 'fade'
          ? 600
          : 800;
  switch (kind) {
    case 'cut':
      return { kind };
    case 'fastForward':
      return { kind, speed: from.kind === 'fastForward' ? from.speed : 16 };
    case 'timeJump':
      return { kind, durationMs: duration };
    default:
      // Only plays are joined here: the window is centred and the game sound is left alone.
      return { kind, durationMs: duration, align: 'center', fadeGameplaySound: false };
  }
}

/** The rows of the transition into `place`'s clip; none for a clip that is no gameplay at a cut between plays. */
export function transitionRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
): HTMLElement[] {
  const { state, facts, frameMs } = ctx;
  const clip = place.clip;
  if (clip.kind !== 'gameplay' || clip.transitionIn === null) return [];
  // A join with a card has no rows here yet.
  const before = place.track.clips[place.track.clips.indexOf(clip) - 1];
  if (before === undefined || joinKind(before, clip)?.kind !== 'play') return [];
  const transition = clip.transitionIn;
  const join = effectiveTransition(state.timeline, clip.id, { facts, frameMs });
  const set = (next: Transition): void => {
    state.edit({ op: 'setTransition', clip: clip.id, transition: next });
  };
  const rows: HTMLElement[] = [
    formRow(
      'Transition',
      new Select<Transition['kind']>({
        label: 'Transition',
        name: 'clip-transition',
        small: true,
        options: TRANSITION_KINDS.map((kind) => ({
          value: kind,
          label: TRANSITION_INFO[kind].name,
        })),
        value: transition.kind,
        onChange: (kind) => set(transitionOfKind(kind, transition)),
      }).element,
    ),
  ];
  if (transition.kind === 'fastForward') {
    rows.push(
      formRow(
        'Speed',
        new Select<string>({
          label: 'Fast-forward speed',
          name: 'clip-transition-speed',
          small: true,
          options: ['8', '16', '32'].map((value) => ({ value, label: `${value}×` })),
          value: String(transition.speed),
          onChange: (value) => set({ kind: 'fastForward', speed: Number(value) as 8 | 16 | 32 }),
        }).element,
      ),
    );
  } else if (transition.kind !== 'cut') {
    const label = 'Length of the transition';
    rows.push(
      formRow(
        'Length',
        numberField({
          value: transition.durationMs / 1000,
          name: 'clip-transition-length',
          unit: 's',
          step: 0.1,
          scrub: {
            perPixel: frameMs / 1000,
            min: 0.2,
            max: 5,
            decimals: 3,
            live: (seconds) =>
              state.previewEdit({
                op: 'setTransition',
                clip: clip.id,
                transition: { ...transition, durationMs: Math.round(seconds * 1000) },
              }),
            end: () => {
              state.finish(label);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (seconds) => set({ ...transition, durationMs: Math.round(seconds * 1000) }),
        }),
      ),
    );
  }
  if (join !== null) {
    rows.push(
      el('p', {
        class: 'studio-note',
        text: `${joinLabel(join, transition)}. ${TRANSITION_INFO[transition.kind].description}`,
      }),
    );
  }
  return rows;
}
