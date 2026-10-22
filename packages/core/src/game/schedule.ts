/**
 * The things the engine does by itself at times known in advance (hit
 * window deadlines, slider starts, scoring points and ends, spinner starts
 * and ends), built once per play and run in time order.
 */

import type { ProcessedBeatmap, Slider } from '../objects/types.ts';
import type { JudgementTiming } from '../rules/types.ts';

/** Order of things scheduled for the same time. */
const PRIORITY_START = 0;
const PRIORITY_POINT = 1;
const PRIORITY_DEADLINE = 2;
const PRIORITY_END = 3;

export type ScheduledAction =
  | 'circleDeadline'
  | 'headDeadline'
  | 'sliderStart'
  | 'sliderPoint'
  | 'sliderEnd'
  | 'spinnerStart'
  | 'spinnerEnd';

/** Which `JudgementTiming` setting says when a scheduled thing happens. */
export type ScheduledGroup = keyof Pick<JudgementTiming, 'scoringPoints' | 'deadlines'>;

/** Something that happens by itself at a time known in advance. */
export interface Scheduled {
  readonly time: number;
  readonly priority: number;
  readonly objectIndex: number;
  /** Index into `Slider.events` for `sliderPoint`, otherwise 0. */
  readonly eventIndex: number;
  /** Order among a slider's scoring points at equal times (`pointSequence`). */
  readonly sequence: number;
  readonly action: ScheduledAction;
  readonly group: ScheduledGroup;
}

/**
 * Order of a slider's scoring point `eventIndex` among the slider's points
 * at equal times: its index, except that the tail comes after every other
 * point.
 */
export function pointSequence(slider: Slider, eventIndex: number): number {
  return slider.events[eventIndex]!.kind === 'tail' ? slider.events.length : eventIndex;
}

/** Sorts scheduled things: by time, then priority, then object and scoring point (tail last). */
export function compareScheduled(a: Scheduled, b: Scheduled): number {
  return (
    a.time - b.time ||
    a.priority - b.priority ||
    a.objectIndex - b.objectIndex ||
    a.sequence - b.sequence
  );
}

/**
 * Everything scheduled for `beatmap`, sorted by `compareScheduled` (starts,
 * scoring points, deadlines, ends at equal times). A circle or slider head
 * is missed `missAfter` after its time; a slider's tick, repeat or tail is
 * judged at `pointTime(slider, eventIndex)`.
 */
export function buildSchedule(
  beatmap: ProcessedBeatmap,
  missAfter: number,
  pointTime: (slider: Slider, eventIndex: number) => number,
  sliderEndTime: (slider: Slider) => number = (slider) => slider.endTime,
): Scheduled[] {
  const schedule: Scheduled[] = [];
  const add = (
    time: number,
    priority: number,
    objectIndex: number,
    action: ScheduledAction,
    eventIndex = 0,
    sequence = eventIndex,
  ): void => {
    const group: ScheduledGroup =
      priority === PRIORITY_START || priority === PRIORITY_POINT ? 'scoringPoints' : 'deadlines';
    schedule.push({ time, priority, objectIndex, eventIndex, sequence, action, group });
  };

  for (const object of beatmap.hitObjects) {
    switch (object.kind) {
      case 'circle':
        add(object.time + missAfter, PRIORITY_DEADLINE, object.index, 'circleDeadline');
        break;
      case 'slider':
        add(object.time, PRIORITY_START, object.index, 'sliderStart');
        object.events.forEach((event, eventIndex) => {
          if (event.kind === 'head') return;
          add(
            pointTime(object, eventIndex),
            PRIORITY_POINT,
            object.index,
            'sliderPoint',
            eventIndex,
            pointSequence(object, eventIndex),
          );
        });
        add(object.time + missAfter, PRIORITY_DEADLINE, object.index, 'headDeadline');
        add(sliderEndTime(object), PRIORITY_END, object.index, 'sliderEnd');
        break;
      case 'spinner':
        add(object.time, PRIORITY_START, object.index, 'spinnerStart');
        add(object.endTime, PRIORITY_END, object.index, 'spinnerEnd');
        break;
    }
  }

  return schedule.sort(compareScheduled);
}
