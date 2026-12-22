import type { EditTimeline, SceneClip } from './edit-timeline.ts';
import { playIsDecided } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import { playMomentAt } from './replay.ts';

/**
 * Whether the play is not over yet when `card` begins. A card cut in two begins once, where its
 * animation does, so that both halves agree.
 */
export function startsBeforePlayIsOver(
  timeline: Readonly<EditTimeline>,
  card: Readonly<SceneClip>,
  facts: Readonly<PlayFacts>,
): boolean {
  const moment = playMomentAt(timeline, card.start - card.inPoint);
  return !playIsDecided(facts, moment ?? timeline.playExtent.start);
}

/** Whether `card` says that its result is the final one. */
export function showsFinalTag(
  timeline: Readonly<EditTimeline>,
  card: Readonly<SceneClip>,
  facts: Readonly<PlayFacts>,
): boolean {
  return (
    card.finalTag === true &&
    card.replay === undefined &&
    startsBeforePlayIsOver(timeline, card, facts)
  );
}
