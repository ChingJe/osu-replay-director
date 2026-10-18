/**
 * The things the engine does by itself at times known in advance (hit
 * window deadlines, slider starts, scoring points and ends, spinner starts
 * and ends), built once per beatmap and run in time order.
 */

import type { ProcessedBeatmap } from '../objects/types.ts';
import type { HitWindows } from '../rules/types.ts';

/** Order of things scheduled for the same time. */
const PRIORITY_START = 0;
const PRIORITY_POINT = 1;
const PRIORITY_DEADLINE = 2;
const PRIORITY_END = 3;

type ScheduledAction =
  | 'circleDeadline'
  | 'headDeadline'
  | 'sliderStart'
  | 'sliderPoint'
  | 'sliderEnd'
  | 'spinnerStart'
  | 'spinnerEnd';

/** Something that happens by itself at a time known in advance. */
export interface Scheduled {
  readonly time: number;
  readonly priority: number;
  readonly objectIndex: number;
  /** Index into `Slider.events` for `sliderPoint`, otherwise 0. */
  readonly eventIndex: number;
  readonly action: ScheduledAction;
}

/**
 * Everything scheduled for `beatmap`, sorted by time, then by priority
 * (starts, scoring points, deadlines, ends), then by object and scoring
 * point. A circle or slider head is missed `hitWindows.hit50` after its time.
 */
export function buildSchedule(
  beatmap: ProcessedBeatmap,
  hitWindows: Readonly<HitWindows>,
): Scheduled[] {
  const hit50 = hitWindows.hit50;
  const schedule: Scheduled[] = [];
  const add = (
    time: number,
    priority: number,
    objectIndex: number,
    action: ScheduledAction,
    eventIndex = 0,
  ): void => {
    schedule.push({ time, priority, objectIndex, eventIndex, action });
  };

  for (const object of beatmap.hitObjects) {
    switch (object.kind) {
      case 'circle':
        add(object.time + hit50, PRIORITY_DEADLINE, object.index, 'circleDeadline');
        break;
      case 'slider':
        add(object.time, PRIORITY_START, object.index, 'sliderStart');
        object.events.forEach((event, eventIndex) => {
          if (event.kind === 'head') return;
          add(event.time, PRIORITY_POINT, object.index, 'sliderPoint', eventIndex);
        });
        add(object.time + hit50, PRIORITY_DEADLINE, object.index, 'headDeadline');
        add(object.endTime, PRIORITY_END, object.index, 'sliderEnd');
        break;
      case 'spinner':
        add(object.time, PRIORITY_START, object.index, 'spinnerStart');
        add(object.endTime, PRIORITY_END, object.index, 'spinnerEnd');
        break;
    }
  }

  return schedule.sort(
    (a, b) =>
      a.time - b.time ||
      a.priority - b.priority ||
      a.objectIndex - b.objectIndex ||
      a.eventIndex - b.eventIndex,
  );
}
