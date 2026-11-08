/**
 * "Make default" on a card join of the time line: the transition into a clip at a join with a
 * card becomes the transition new projects start with at their cards (the time line rules of
 * the export settings). Only the settings change: no project, layout preset or other clip does.
 */

import type { Transition, WindowedTransition } from '@ord/core/edit';
import { DEFAULT_TIMELINE_RULES, joinKind } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import type { ToastKind } from '../messages.ts';
import type { StudioState } from '../project/studio-state.ts';

/** What the studio gives to make a default. */
export interface CardDefaultHost {
  readonly state: StudioState;
  prefs(): Prefs;
  applyPrefs(next: Prefs): void;
  toast(message: string, kind?: ToastKind): void;
}

/** How the toast names a transition's kind. */
const KIND_NAME = { fade: 'fade through black', crossfade: 'crossfade' } as const;

/**
 * The transition `current` (at a join of kind `join`) becomes as a default: between two cards
 * only its kind and length are the join's own (the alignment is always centred there and there is
 * no game sound), so the rest stays as the default already has it.
 */
export function cardDefaultFrom(
  current: Readonly<WindowedTransition>,
  join: { kind: 'card'; card: 'left' | 'right' | 'both' },
  before: Readonly<Transition>,
): Transition {
  if (join.card !== 'both') return { ...current };
  // A default that is a cut has no alignment to keep: the usual one stands.
  const kept = 'align' in before ? before : DEFAULT_TIMELINE_RULES.cardTransition;
  if (!('align' in kept)) return { ...current };
  return { ...current, align: kept.align, fadeGameplaySound: kept.fadeGameplaySound };
}

/** Makes the transition into the clip `clipId` the default for cards; says so in a toast. */
export function makeCardDefault(host: CardDefaultHost, clipId: string): void {
  const { timeline } = host.state;
  const track = timeline.video.find((candidate) => candidate.clips.some((c) => c.id === clipId));
  const index = track === undefined ? -1 : track.clips.findIndex((c) => c.id === clipId);
  const clip = track?.clips[index];
  const before = track?.clips[index - 1];
  if (clip === undefined || before === undefined) return;
  if (clip.kind !== 'gameplay' && clip.kind !== 'scene') return;
  const transition = clip.transitionIn;
  const join = joinKind(before, clip);
  if (transition === null || join?.kind !== 'card') return;
  if (transition.kind !== 'fade' && transition.kind !== 'crossfade') return;
  const prefs = host.prefs();
  const { timeline: rules } = prefs.export;
  const cardTransition = cardDefaultFrom(transition, join, rules.cardTransition);
  host.applyPrefs({
    ...prefs,
    export: { ...prefs.export, timeline: { ...rules, cardTransition } },
  });
  host.toast(
    `New projects start with a ${(transition.durationMs / 1000).toFixed(1)} s ${KIND_NAME[transition.kind]} at the cards`,
    'success',
  );
}
