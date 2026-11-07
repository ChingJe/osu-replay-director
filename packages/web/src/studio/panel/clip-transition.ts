/**
 * The panel's rows for the transition into a clip (gameplay or a card) at a join: its kind, its
 * length or fast-forward speed, how long it plays in the end (the clips around the cut can shorten
 * it) and what it does. At a join with a card, also where the window lies (on the card or centred
 * on the cut) and whether the gameplay sound fades with the picture.
 */

import { TRANSITION_LIMITS, effectiveTransition, joinKind } from '@ord/core/edit';
import type { ClipPlace, EffectiveTransition, JoinKind, Transition } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { Segmented } from '../../ui/segmented.ts';
import { Select } from '../../ui/select.ts';
import { createSwitch } from '../../ui/switch.ts';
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

/** The kinds a join with a card can have: no fast-forward or time skip, which need two plays. */
const CARD_KINDS: readonly Transition['kind'][] = ['cut', 'fade', 'crossfade'];

/**
 * The transition of `kind` for a join of kind `join`, with the length, alignment and game sound of
 * `from` where it has them (the defaults otherwise; a cut becomes the default for the join).
 */
export function transitionOfKind(
  kind: Transition['kind'],
  from: Transition,
  join: JoinKind,
  fallback: Transition,
): Transition {
  const base = from.kind === 'cut' && join.kind === 'card' ? fallback : from;
  const duration =
    'durationMs' in base
      ? base.durationMs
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
    default: {
      // Alignment and game sound only mean something at a join of a card and a play.
      const own = join.kind === 'card' && join.card !== 'both' && 'align' in base;
      return {
        kind,
        durationMs: duration,
        align: own ? base.align : join.kind === 'card' && join.card !== 'both' ? 'card' : 'center',
        fadeGameplaySound: own ? base.fadeGameplaySound : false,
      };
    }
  }
}

/** What the look of a crossfade or a fade at a join with a card is (the note under the rows). */
function cardNote(join: Readonly<EffectiveTransition>, transition: Transition): string {
  if (transition.kind === 'cut') return 'Cuts straight between the card and the next part.';
  const side = join.join.kind === 'card' ? join.join.card : 'both';
  const fade =
    transition.kind === 'crossfade'
      ? 'Crossfade: the blurred card background sharpens into the gameplay background, the card text fades out and the HUD fades in. It never goes through black.'
      : 'Fade through black: the first part fades to black, the other fades in from it.';
  if (side === 'both') return `${fade} Between two cards the window is centred on the cut.`;
  const held = side === 'left' ? 'first' : 'last';
  return `${fade} The gameplay side holds its ${held} frame${
    join.align === 'card'
      ? ' for the whole window, so no gameplay time is lost'
      : ' where it has no more'
  }.`;
}

/** The rows of the transition into `place`'s clip; none for a clip with no join on its left. */
export function transitionRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
): HTMLElement[] {
  const { state, facts, frameMs } = ctx;
  const clip = place.clip;
  if ((clip.kind !== 'gameplay' && clip.kind !== 'scene') || clip.transitionIn === null) return [];
  const before = place.track.clips[place.track.clips.indexOf(clip) - 1];
  const kind = before === undefined ? null : joinKind(before, clip);
  if (before === undefined || kind === null) return [];
  const transition = clip.transitionIn;
  const join = effectiveTransition(state.timeline, clip.id, { facts, frameMs });
  const fallback = state.editContext().defaultCardTransition ?? { kind: 'cut' };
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
        options: (kind.kind === 'card' ? CARD_KINDS : TRANSITION_KINDS).map((option) => ({
          value: option,
          label: TRANSITION_INFO[option].name,
        })),
        value: transition.kind,
        onChange: (next) => set(transitionOfKind(next, transition, kind, fallback)),
      }).element,
    ),
  ];
  const windowed = transition.kind === 'fade' || transition.kind === 'crossfade';
  // Where the window lies: only a card and a play have a card's side to choose.
  const choosesSide = kind.kind === 'card' && kind.card !== 'both' && windowed;
  if (choosesSide) {
    const align = formRow(
      'Align',
      new Segmented<'card' | 'center'>({
        label: 'Where the transition lies',
        name: 'clip-transition-align',
        options: [
          { value: 'card', label: 'Card side' },
          { value: 'center', label: 'Centered on the cut' },
        ],
        value: transition.align,
        onChange: (align) => set({ ...transition, align }),
      }).element,
    );
    align.classList.add('studio-row--stack');
    rows.push(align);
  }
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
    const label = 'Duration of the transition';
    const limits = TRANSITION_LIMITS[transition.kind];
    rows.push(
      formRow(
        'Duration',
        numberField({
          value: transition.durationMs / 1000,
          name: 'clip-transition-duration',
          unit: 's',
          step: 0.1,
          scrub: {
            perPixel: frameMs / 1000,
            min: limits.min / 1000,
            max: limits.max / 1000,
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
  // The game sound only has a window to fade over beside a play (a failure effect has none).
  const playSide = kind.kind === 'card' && kind.card === 'left' ? clip : before;
  if (choosesSide && playSide.kind === 'gameplay') {
    const opening = kind.kind === 'card' && kind.card === 'left';
    rows.push(
      el('div', { class: 'studio-switch-line' }, [
        createSwitch({
          label: 'Fade the gameplay sound too',
          name: 'clip-transition-sound',
          checked: transition.fadeGameplaySound,
          onChange: (fadeGameplaySound) => set({ ...transition, fadeGameplaySound }),
        }),
      ]),
      el('p', {
        class: 'studio-note',
        text: `Off by default: the song would lose its ${opening ? 'first' : 'last'} ${(transition.durationMs / 1000).toFixed(1)} s.`,
      }),
    );
  }
  if (join !== null) {
    rows.push(
      el('p', {
        class: 'studio-note',
        text:
          kind.kind === 'card'
            ? `${joinLabel(join, transition)}. ${cardNote(join, transition)}`
            : `${joinLabel(join, transition)}. ${TRANSITION_INFO[transition.kind].description}`,
      }),
    );
  }
  return rows;
}
