import { describe, expect, it } from 'vitest';
import { playfieldClipsOf, stepWithPlay } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import {
  DOUBLE_TIME,
  FAILED,
  PASSED,
  SKIPPED,
  cardsOf,
  horizontal,
  vertical,
} from './vertical-opening-fixtures.ts';

const HALF_TIME: PlayFacts = { ...PASSED, play: { ...PASSED.play, clockRate: 0.75 } };
const PLAYS: readonly [string, PlayFacts][] = [
  ['a pass', PASSED],
  ['a failed play', FAILED],
  ['DT', DOUBLE_TIME],
  ['HT', HALF_TIME],
  ['a skipped intro', SKIPPED],
];

/** A horizontal project of before, whose results card shows the result. */
function ofBefore(facts: PlayFacts): StudioProject {
  const project = horizontal(facts);
  for (const card of cardsOf(project.timeline, 'results')) delete card.replay;
  return project;
}

describe('the results card of a new vertical version', () => {
  it.each(PLAYS)('reads the replay in step with the play under it: %s', async (_, facts) => {
    for (const start of ['Arc Vertical', 'Block Vertical', 'Shrink this layout']) {
      const made = await vertical(ofBefore(facts), facts, start);
      const [card] = cardsOf(made.timeline, 'results');
      expect(card!.replay, start).toEqual({ inPoint: stepWithPlay(made.timeline, card!) });
      const [play] = playfieldClipsOf(made.timeline);
      // Over the play it is a moment of it; after a failed one, where it stopped.
      expect(card!.replay!.inPoint, start).toBeGreaterThan(play!.inPoint);
    }
  });
});
