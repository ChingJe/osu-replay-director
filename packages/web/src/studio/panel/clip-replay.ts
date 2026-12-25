/**
 * The panel's rows for what a clip shows of the play: for the clips whose user chooses (a results
 * card, an element that reads the play) the choice between the play's result and the replay, and
 * where in the replay they start; for a playfield the range of the replay it shows.
 */

import {
  canReadReplay,
  clipDuration,
  clipPlaces,
  readsReplay,
  heldInReplay,
  replayClipOrigin,
  replayInPoint,
  startsBeforePlayIsOver,
  stepWithPlay,
  onePlay,
  playOf,
} from '@ord/core/edit';
import type { ClipPlace, ElementClip, SceneClip, TimelineEdit } from '@ord/core/edit';
import { readsFinalTag } from '@ord/core';
import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { Nudge } from '../../ui/nudge.ts';
import { formRow } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formatClock, formatTenths, readTime } from '../../ui/time-format.ts';
import { whenDone } from '../../ui/when-done.ts';
import type { PanelContext } from './context.ts';
import { button, infoRow, note, withTip } from './parts.ts';

/** A clip whose user chooses between the play's result and the replay. */
type Reader = ElementClip | SceneClip;

const tipsFor = (clip: 'card' | 'clip') => ({
  source: `Result: the whole play. Replay: counts on with the play under the ${clip}.`,
  inStep: `Already in step with the play under the ${clip}`,
});
const MATCH_TIP = 'Starts at the moment of the play that is under the start of the clip';
const TAG_TIP = 'Says on the card that its numbers are the result of the whole play';
const TAG_NOT_NOW = `${TAG_TIP}. Shows only when the card starts before the play is over`;

const tipsOf = (clips: readonly Reader[]) =>
  tipsFor(clips.every((clip) => clip.kind === 'scene') ? 'card' : 'clip');

/** The value all of `values` have; undefined when they differ. */
function shared<T>(values: readonly T[]): T | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

function rangeText(ctx: PanelContext, clip: Reader | ClipPlace['clip']): string {
  const rate = ctx.state.timeline.clockRate;
  const from = readsReplay(clip) ? replayInPoint(clip) : 0;
  const to = from + clipDuration(clip, rate) * rate;
  return `${formatTenths(from)} – ${formatTenths(to)} of the replay`;
}

/** How far a clip is from the play under it (beatmap ms, positive when ahead); 0 within half a frame. */
function offsetOf(ctx: PanelContext, clip: Reader): number {
  if (!readsReplay(clip)) return 0;
  const { timeline } = ctx.state;
  const offset = replayInPoint(clip) - stepWithPlay(timeline, clip.start, playOf(clip));
  return Math.abs(offset) < (ctx.frameMs * timeline.clockRate) / 2 ? 0 : offset;
}

/** Whether `clip` reads the playback of the play itself, not one a moment beside it. */
function isInStep(ctx: PanelContext, clip: Reader): boolean {
  if (!readsReplay(clip)) return true;
  const { timeline } = ctx.state;
  const matched = {
    ...clip,
    replay: { inPoint: stepWithPlay(timeline, clip.start, playOf(clip)) },
  };
  const [now, then] = [clip, matched].map((one) => replayClipOrigin(one, timeline.clockRate));
  return now === then;
}

function offsetText(offset: number): string {
  if (offset === 0) return '';
  const seconds = Math.abs(offset) / 1000;
  const length = seconds < 0.1 ? seconds.toFixed(2) : seconds.toFixed(1);
  return `, ${length} s ${offset < 0 ? 'behind' : 'ahead of'} the play under it`;
}

interface StartRun {
  readonly clips: readonly string[];
  readonly from: number;
}

/** The runs of arrow keys in the field, which outlive it: the panel is drawn again at every key. */
const runs = new WeakMap<StudioState, Nudge<StartRun>>();

const startEdit = (clips: readonly string[], startsAt: number | 'match'): TimelineEdit => ({
  op: 'setReplay',
  clips: [...clips],
  patch: { startsAt },
});

/** `ms` within the replay of one of `clips` at least: the edit holds each clip within its own. */
function heldInReplays(state: StudioState, clips: readonly string[], ms: number): number {
  const places = clipPlaces(state.timeline);
  const held = clips.flatMap((id) => {
    const clip = places.get(id)?.clip;
    return clip === undefined ? [] : [heldInReplay(state.timeline, ms, playOf(clip))];
  });
  if (held.length === 0 || held.includes(ms)) return ms;
  return ms > held[0]! ? Math.max(...held) : Math.min(...held);
}

function runOf(state: StudioState): Nudge<StartRun> {
  let run = runs.get(state);
  if (run === undefined) {
    run = new Nudge<StartRun>({
      show: (_id, { clips, from }, moved) =>
        state.previewEdit(startEdit(clips, heldInReplays(state, clips, from + moved))),
      finish: () => state.finish('Replay start'),
      cancel: () => state.cancel(),
    });
    runs.set(state, run);
  }
  return run;
}

function startField(ctx: PanelContext, clips: readonly string[], start: number | undefined) {
  const { state } = ctx;
  const written = start === undefined ? '' : formatClock(start);
  const input = el('input', {
    attrs: {
      type: 'text',
      value: written,
      placeholder: start === undefined ? 'Mixed' : '',
      spellcheck: 'false',
      'aria-label': 'Starts at',
      'data-field': 'replay-start',
    },
  });
  const typed = (): number | null => (input.value === written ? null : readTime(input.value));
  whenDone(input, () => {
    const time = typed();
    // A text that is no time leaves the start as it is, and the field says what that is.
    if (time === null) input.value = written;
    else state.edit(startEdit(clips, heldInReplays(state, clips, time)));
  });
  input.addEventListener('keydown', (event) => {
    const run = runOf(state);
    if (event.key === 'Enter') input.blur();
    else if (event.key === 'Escape' && run.cancel()) event.stopPropagation();
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const from = typed() ?? start;
      const frames = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1);
      run.move(clips.join(','), frames * ctx.frameMs * state.timeline.clockRate, 0, () =>
        from === undefined ? undefined : { clips, from },
      );
    }
  });
  return el('label', { class: 'input input--sm studio-num' }, [input]);
}

function startRow(ctx: PanelContext, clips: readonly Reader[]): HTMLElement {
  const ids = clips.map((clip) => clip.id);
  const starts = clips.map((clip) => (readsReplay(clip) ? replayInPoint(clip) : 0));
  const inStep = clips.every((clip) => isInStep(ctx, clip));
  const match = button('Match the play', 'match-play', () => {
    if (match.getAttribute('aria-disabled') !== 'true') ctx.state.edit(startEdit(ids, 'match'));
  });
  if (inStep) match.setAttribute('aria-disabled', 'true');
  const row = formRow(
    'Starts at',
    el('div', { class: 'studio-replay-start' }, [
      startField(ctx, ids, shared(starts)),
      withTip(match, inStep ? tipsOf(clips).inStep : MATCH_TIP),
    ]),
    'replayIn',
  );
  row.classList.add('studio-row--replay-start');
  return row;
}

function tagRow(ctx: PanelContext, cards: readonly SceneClip[]): HTMLElement {
  const { state, facts } = ctx;
  const on = shared(cards.map((card) => card.finalTag === true));
  const needed = cards.some((card) => startsBeforePlayIsOver(state.timeline, card, onePlay(facts)));
  const control = createSwitch({
    label: 'Final result',
    stateText: { on: 'On', off: 'Off' },
    name: 'final-tag',
    checked: on === true,
    mixed: on === undefined,
    onChange: (finalTag) =>
      state.edit({ op: 'setReplay', clips: cards.map((card) => card.id), patch: { finalTag } }),
  });
  return withTip(formRow('Final result', control, 'finalTag'), needed ? TAG_TIP : TAG_NOT_NOW);
}

/**
 * What the clips among `clips` whose user chooses show of the play: the source, then where in the
 * replay they start (those that read it), or whether the card says that it is the final result.
 * A change is written to each of them in one step; no rows when none of them has the choice.
 */
export function sourceRows(
  ctx: PanelContext,
  clips: readonly Readonly<ClipPlace['clip']>[],
): HTMLElement[] {
  const readers = clips.filter((clip): clip is Reader => canReadReplay(clip));
  if (readers.length === 0) return [];
  const source = shared(readers.map((clip) => (readsReplay(clip) ? 'replay' : 'result')));
  const select = new Select<'replay' | 'result'>({
    label: 'What the clip shows',
    name: 'clip-source',
    small: true,
    options: [
      { value: 'result', label: 'Result' },
      { value: 'replay', label: 'Replay' },
    ],
    value: source ?? null,
    emptyLabel: 'Mixed',
    onChange: (to) =>
      ctx.state.edit({
        op: 'setReplay',
        clips: readers.map((clip) => clip.id),
        patch: { source: to },
      }),
  });
  const rows = [withTip(formRow('Source', select.element, 'source'), tipsOf(readers).source)];
  const following = readers.filter((clip) => readsReplay(clip));
  if (following.length > 0) {
    rows.push(startRow(ctx, following));
    const [only] = following;
    if (clips.length === 1) {
      rows.push(note(`Shows ${rangeText(ctx, only!)}${offsetText(offsetOf(ctx, only!))}`));
    }
  }
  const tagged = readers.filter(
    (clip): clip is SceneClip =>
      clip.kind === 'scene' &&
      !readsReplay(clip) &&
      readsFinalTag(currentStyles(), { type: clip.scene, styleId: clip.styleId }),
  );
  if (tagged.length > 0) rows.push(tagRow(ctx, tagged));
  return rows;
}

/** The range rows of a playfield clip. */
export function playfieldSourceRows(
  ctx: PanelContext,
  { clip }: Extract<ClipPlace, { kind: 'video' }>,
): HTMLElement[] {
  if (!readsReplay(clip)) return [];
  return [
    withTip(
      infoRow('Shows', rangeText(ctx, clip)),
      'Dragging an edge or splitting keeps the replay in step with the clip.',
    ),
    infoRow('Replay in', formatClock(replayInPoint(clip))),
  ];
}
