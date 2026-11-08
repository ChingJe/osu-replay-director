/**
 * The row of the Video export category for the transition new projects start with at their cards
 * (`Prefs.export.timeline.cardTransition`): its kind, and for a crossfade or a fade its length,
 * where the window lies (on the card or centred on the cut) and whether the gameplay sound fades
 * with the picture. A project's own transitions are set on its time line; this is only where new
 * ones start.
 */

import { DEFAULT_TIMELINE_RULES, TRANSITION_LIMITS } from '@ord/core/edit';
import type { Transition, WindowedTransition } from '@ord/core/edit';
import { el } from '../dom.ts';
import type { ExportPrefs } from '../prefs/export-prefs.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import {
  ALIGN_OPTIONS,
  CARD_KINDS,
  kindOptions,
  transitionOfKind,
} from '../ui/transition-choices.ts';
import { slider } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

function setCardTransition(ctx: SettingsContext, cardTransition: Transition): void {
  const current: ExportPrefs = ctx.prefs().export;
  ctx.update({ export: { ...current, timeline: { ...current.timeline, cardTransition } } });
}

export function cardTransitionControl(ctx: SettingsContext): HTMLElement {
  const read = (): Transition => ctx.prefs().export.timeline.cardTransition;
  const windowOf = (): WindowedTransition => read() as WindowedTransition;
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
        value: first.kind === 'cut' ? 800 : (first as WindowedTransition).durationMs,
        format: (value) => `${(value / 1000).toFixed(1)} s`,
        onInput: (durationMs) => setCardTransition(ctx, { ...windowOf(), durationMs }),
      }),
    ),
    labelled(
      'Align',
      new Segmented<'card' | 'center'>({
        label: 'Where the transition lies',
        name: 'card-transition-align',
        options: ALIGN_OPTIONS,
        value: first.kind === 'cut' ? 'card' : (first as WindowedTransition).align,
        onChange: (align) => setCardTransition(ctx, { ...windowOf(), align }),
      }).element,
    ),
    createSwitch({
      label: 'Fade the gameplay sound too',
      checked: first.kind !== 'cut' && (first as WindowedTransition).fadeGameplaySound,
      name: 'card-transition-sound',
      onChange: (fadeGameplaySound) => setCardTransition(ctx, { ...windowOf(), fadeGameplaySound }),
    }),
  );
  details.hidden = first.kind === 'cut';

  const kind = new Select<Transition['kind']>({
    label: 'Transition at the cards',
    name: 'card-transition-kind',
    options: kindOptions(CARD_KINDS),
    value: first.kind,
    onChange: (next) => {
      // Between a card and a play, as at the cards of a new project.
      const join = { kind: 'card', card: 'left' } as const;
      setCardTransition(
        ctx,
        transitionOfKind(next, read(), join, DEFAULT_TIMELINE_RULES.cardTransition),
      );
      // The controls below show the new transition's values (a cut has none: they start afresh).
      ctx.refreshRow('card-transition');
    },
  });
  return el('div', { class: 'setting-stack' }, [kind.element, details]);
}
