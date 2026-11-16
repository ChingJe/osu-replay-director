/**
 * The looping sounds of a play for the offline mix: when a slider's slide sound plays (while its
 * ball is tracked) and when a spinner's spin sound plays (while it is spun) with its rising
 * pitch. The player starts and stops these loops frame by frame from the engine's state
 * (`PlayStates.slidingSlider`, `spinningSpinner`, `spinnerSpinRate`); this runs the same engine
 * over the whole play in steps of `stepMs` and records the same decisions, so the mix sounds as
 * the preview did.
 */

import type { Game, GameEvent, GameFrame, HitSoundInfo, ProcessedBeatmap } from '@ord/core';
import { PlayStates } from '../../playback/play-states.ts';
import { spinnerSpinRate } from '../../playback/sounds.ts';

/** One stretch of a looping sound, beatmap ms. */
export type LoopSpan =
  | {
      readonly kind: 'slide';
      readonly start: number;
      readonly end: number;
      readonly info: HitSoundInfo;
    }
  /** `rates`: the spin sound's playback rate (`spinnerSpinRate`) at each step, in time order. */
  | {
      readonly kind: 'spin';
      readonly start: number;
      readonly end: number;
      readonly rates: readonly { readonly time: number; readonly rate: number }[];
    };

/**
 * The loops of a play: a fresh engine fed `frames` (the session's frames with their updates,
 * `framesWithUpdates`) and advanced every `stepMs` (10 by default) of beatmap time from the
 * first frame to the end. `spinnerFrequencyModulate` false keeps the spin rate at 1.
 */
export function loopSpans(
  game: Game,
  frames: Iterable<GameFrame>,
  beatmap: ProcessedBeatmap,
  options: { stepMs?: number; spinnerFrequencyModulate: boolean },
): LoopSpan[] {
  const stepMs = options.stepMs ?? DEFAULT_STEP_MS;
  if (!(stepMs > 0) || !Number.isFinite(stepMs)) throw new RangeError(`Invalid step: ${stepMs}`);
  const iterator = frames[Symbol.iterator]();
  let next = iterator.next();
  if (next.done) return [];
  const first = next.value.time;
  let lastEnd = Number.NEGATIVE_INFINITY;
  for (const object of beatmap.hitObjects) lastEnd = Math.max(lastEnd, object.endTime);

  const states = new PlayStates(beatmap, game.rules.client);
  const spans: LoopSpan[] = [];
  let slide: { start: number; info: HitSoundInfo } | null = null;
  let spin: { start: number; rates: { time: number; rate: number }[] } | null = null;
  const closeSlide = (time: number): void => {
    if (slide !== null)
      spans.push({ kind: 'slide', start: slide.start, end: time, info: slide.info });
    slide = null;
  };
  const closeSpin = (time: number): void => {
    if (spin !== null)
      spans.push({ kind: 'spin', start: spin.start, end: time, rates: spin.rates });
    spin = null;
  };

  // As the player's frame loop: the frames due by `time`, then what happens by itself, then the
  // loops follow the state; a completed or failed play stops them.
  for (let step = 0; ; step++) {
    const time = first + step * stepMs;
    const events: GameEvent[] = [];
    while (!next.done && next.value.time <= time) {
      for (const event of game.applyFrame(next.value)) events.push(event);
      next = iterator.next();
    }
    if (next.done) for (const event of game.endInput()) events.push(event);
    for (const event of game.advance(time)) events.push(event);
    let over = false;
    for (const event of events) {
      states.apply(event);
      if (event.type === 'completed' || event.type === 'failed') over = true;
    }
    if (over) {
      closeSlide(time);
      closeSpin(time);
      break;
    }

    const sliding = states.slidingSlider;
    const slider = sliding === null ? undefined : beatmap.hitObjects[sliding];
    const info = slider?.hitSound;
    // One slide sound plays at a time; a slider that sounds the same continues it.
    if (slide !== null && (info === undefined || !sameHitSound(slide.info, info))) closeSlide(time);
    if (slide === null && info !== undefined) slide = { start: time, info };

    const spinning = states.spinningSpinner(game.objects, time);
    const state = spinning === null ? undefined : game.objects[spinning];
    if (state?.kind === 'spinner') {
      spin ??= { start: time, rates: [] };
      const rate = options.spinnerFrequencyModulate ? spinnerSpinRate(state) : 1;
      spin.rates.push({ time, rate });
    } else {
      closeSpin(time);
    }

    if (time > lastEnd && slide === null && spin === null) break;
  }
  return spans.sort((a, b) => a.start - b.start);
}

const DEFAULT_STEP_MS = 10;

function sameHitSound(a: HitSoundInfo, b: HitSoundInfo): boolean {
  return (
    a.hitSound === b.hitSound &&
    a.normalSet === b.normalSet &&
    a.additionSet === b.additionSet &&
    a.index === b.index &&
    a.volume === b.volume &&
    a.filename === b.filename
  );
}
