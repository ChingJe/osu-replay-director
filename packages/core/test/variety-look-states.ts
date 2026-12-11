/**
 * The states the look checks draw the built-in looks in when the data is real: one for each case
 * of the recorded answers (`test-support/variety-case.ts`), in the shapes the extreme data set
 * has them in. A card is drawn settled; a HUD pack with the case's values and, for a leaderboard,
 * once more as a list that follows the play; a thumbnail with the case's facts.
 */
import type { VarietyCase } from '../../../test-support/variety-case.ts';
import type { LookStates } from './look-cases.ts';

/** The pictures the thumbnail states give every style: as the states of the extreme data set. */
const PICTURES = { avatar: true, background: true };

/** The states of `cases`; each is marked as an extreme one, the tier the cases of the checks are in. */
export function varietyStates(cases: readonly VarietyCase[]): LookStates {
  return {
    card: () =>
      cases.map((one) => ({
        name: one.name,
        data: one.scene,
        options: {},
        time: 'settle' as const,
        extreme: true as const,
      })),
    hud: cases.flatMap((one) => [
      { name: one.name, values: one.hud, extreme: true as const },
      {
        name: `${one.name}, follow`,
        only: ['leaderboard'],
        values: one.hud,
        params: { listMode: 'follow' },
        places: [[Number.NEGATIVE_INFINITY, one.follow.place, one.follow.known]] as const,
        extreme: true as const,
      },
    ]),
    thumbnail: () =>
      cases.map((one) => ({
        name: one.name,
        facts: one.thumbnail,
        images: PICTURES,
        extreme: true as const,
      })),
  };
}
