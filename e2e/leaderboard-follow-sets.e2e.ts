// End-to-end check of the leaderboards of the five sets (Arc, Block, Hairline, Arcade and Riso) that
// follow the play. The checks are those of `leaderboard-follow-rig.ts`; the sets draw their
// board where the checks look, so no studio is opened again here.
import { followingSuites } from './leaderboard-follow-rig.ts';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';

followingSuites(LOOK_IDS, false);
