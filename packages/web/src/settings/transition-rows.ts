/**
 * The row of the Video export category for the transition new projects start with at their cards
 * (`Prefs.export.timeline.cardTransition`): its kind, and for a crossfade or a fade its length,
 * where the window lies (on the card or centred on the cut) and whether the gameplay sound fades
 * with the picture. A project's own transitions are set on its time line; this is only where new
 * ones start.
 */

import { DEFAULT_TIMELINE_RULES, TRANSITION_LIMITS } from '@ord/core/edit';
import type { Transition } from '@ord/core/edit';
import { el } from '../dom.ts';
import type { ExportPrefs } from '../export-prefs.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { slider } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

type Windowed = Extract<Transition, { kind: 'fade' | 'crossfade' }>;

const KIND_LABELS = {
  cut: 'Cut',
  crossfade: 'Crossfade',
  fade: 'Fade through black',
} as const;

function setCardTransition(ctx: SettingsContext, cardTransition: Transition): void {
  const current: ExportPrefs = ctx.prefs().export;
  ctx.update({ export: { ...current, timeline: { ...current.timeline, cardTransition } } });
}

/** The transition of `kind`, from `from` where it has a length, alignment and sound (the defaults otherwise). */
function ofKind(kind: keyof typeof KIND_LABELS, from: Transition): Transition {
  if (kind === 'cut') return { kind };
  const base: Windowed =
    from.kind === 'fade' || from.kind === 'crossfade'
      ? from
      : (DEFAULT_TIMELINE_RULES.cardTransition as Windowed);
  return { ...base, kind };
}

export function cardTransitionControl(ctx: SettingsContext): HTMLElement {
  const read = (): Transition => ctx.prefs().export.timeline.cardTransition;
  const windowOf = (): Windowed => read() as Windowed;
  const first = read();
  const lengths = TRANSITION_LIMITS.crossfade;

  const details = el('div', { class: 'setting-stack', attrs: { 'data-field': 'card-details' } });
  const labelled = (label: string, control: HTMLElement): HTMLElement =>
    el('div', { class: 'setting-labelled' }, [
      el('span', { class: 'setting-labelled__label', text: label }),
      control,
    ]);
  details.append(
    labelled(
      'Duration',
      slider({
        name: 'card-transition-duration',
        label: 'Duration of the transition',
        min: lengths.min,
        max: lengths.max,
        step: 100,
        value: first.kind === 'cut' ? 800 : (first as Windowed).durationMs,
        format: (value) => `${(value / 1000).toFixed(1)} s`,
        onInput: (durationMs) => setCardTransition(ctx, { ...windowOf(), durationMs }),
      }),
    ),
    labelled(
      'Align',
      new Segmented<'card' | 'center'>({
        label: 'Where the transition lies',
        name: 'card-transition-align',
        options: [
          { value: 'card', label: 'Card side' },
          { value: 'center', label: 'Centered on the cut' },
        ],
        value: first.kind === 'cut' ? 'card' : (first as Windowed).align,
        onChange: (align) => setCardTransition(ctx, { ...windowOf(), align }),
      }).element,
    ),
    createSwitch({
      label: 'Fade the gameplay sound too',
      checked: first.kind !== 'cut' && (first as Windowed).fadeGameplaySound,
      name: 'card-transition-sound',
      onChange: (fadeGameplaySound) => setCardTransition(ctx, { ...windowOf(), fadeGameplaySound }),
    }),
  );
  details.hidden = first.kind === 'cut';

  const kind = new Select<keyof typeof KIND_LABELS>({
    label: 'Transition at the cards',
    name: 'card-transition-kind',
    options: (Object.keys(KIND_LABELS) as (keyof typeof KIND_LABELS)[]).map((value) => ({
      value,
      label: KIND_LABELS[value],
    })),
    value:
      first.kind === 'cut' || first.kind === 'fade' || first.kind === 'crossfade'
        ? first.kind
        : 'cut',
    onChange: (next) => {
      setCardTransition(ctx, ofKind(next, read()));
      // The controls below show the new transition's values (a cut has none: they start afresh).
      ctx.refreshRow('card-transition');
    },
  });
  return el('div', { class: 'setting-stack' }, [kind.element, details]);
}
