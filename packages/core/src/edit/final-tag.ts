import type { EditTimeline, SceneClip } from './edit-timeline.ts';
import { playIsDecided } from './play-facts.ts';
import { extentOf, factsOf, playOf } from './plays.ts';
import type { PlaysFacts } from './plays.ts';
import { playMomentAt } from './replay.ts';

/**
 * Whether the play is not over yet when `card` begins. A card cut in two begins once, where its
 * animation does, so that both halves agree.
 */
export function startsBeforePlayIsOver(
  timeline: Readonly<EditTimeline>,
  card: Readonly<SceneClip>,
  facts: PlaysFacts,
): boolean {
  const play = playOf(card);
  const moment = playMomentAt(timeline, card.start - card.inPoint, play);
  return !playIsDecided(factsOf(facts, play), moment ?? extentOf(timeline, play).start);
}

/** Whether `card` says that its result is the final one. */
export function showsFinalTag(
  timeline: Readonly<EditTimeline>,
  card: Readonly<SceneClip>,
  facts: PlaysFacts,
): boolean {
  return (
    card.finalTag === true &&
    card.replay === undefined &&
    startsBeforePlayIsOver(timeline, card, facts)
  );
}
