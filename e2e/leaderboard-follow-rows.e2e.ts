// End-to-end check of the leaderboards of the studio's own styles that follow the play (Classic,
// Avatar + grade, Compact rows and Showcase cards), and of a studio opened again from the saved
// project, which draws what the edits drew. The checks are those of `leaderboard-follow-rig.ts`.
import { followingSuites } from './leaderboard-follow-rig.ts';

followingSuites(['classic', 'avatar', 'compact', 'card'], true);
