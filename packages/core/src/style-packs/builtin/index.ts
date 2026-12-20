/**
 * The application's own styles that are style packs: the same format a user's pack is written
 * in, in the `builtin` namespace. Each is checked when the program starts (`builtinPacks`).
 */

import type { StyleNeed, StyleReads } from '../../styles/registry.ts';
import type { StylePackManifest } from '../types.ts';
import { validateStylePack } from '../validate.ts';
import { ACCURACY_CLASSIC } from './accuracy-classic.ts';
import { ACCURACY_SMALL } from './accuracy-small.ts';
import { BPM_CLASSIC } from './bpm-classic.ts';
import { COMBO_BOX } from './combo-box.ts';
import { JUDGEMENTS_CLASSIC } from './judgements-classic.ts';
import { KEYS_CLASSIC } from './keys-classic.ts';
import { KEYS_TRAIL } from './keys-trail.ts';
import { LEADERBOARD_AVATAR } from './leaderboard-avatar.ts';
import { LEADERBOARD_CARD } from './leaderboard-card.ts';
import { LEADERBOARD_CLASSIC } from './leaderboard-classic.ts';
import { LEADERBOARD_COMPACT } from './leaderboard-compact.ts';
import { MAP_INFO_BROADCAST } from './map-info-broadcast.ts';
import { PLAYER_INFO_CLASSIC } from './player-info-classic.ts';
import { PROGRESS_CLASSIC } from './progress-classic.ts';
import { PP_BOX } from './pp-box.ts';
import { PP_CLASSIC } from './pp-classic.ts';
import { PP_FC } from './pp-fc.ts';
import { PP_PLAIN } from './pp-plain.ts';
import { SCORE_CLASSIC } from './score-classic.ts';
import { SCORE_SMALL } from './score-small.ts';
import { STARS_CLASSIC } from './stars-classic.ts';
import { TEXT_PLAIN } from './text-plain.ts';
import { STRAIN_GRAPH_AREA } from './strain-graph-area.ts';
import { STRAIN_GRAPH_CLASSIC } from './strain-graph-classic.ts';
import { COMBO_CLASSIC } from './combo-classic.ts';
import { COMBO_SMALL } from './combo-small.ts';
import { HEALTH_AVATAR } from './health-avatar.ts';
import { HEALTH_CLASSIC } from './health-classic.ts';
import { HIT_ERROR_CLASSIC } from './hit-error-classic.ts';
import { HIT_ERROR_GAME } from './hit-error-game.ts';
import { HIT_ERROR_UR } from './hit-error-ur.ts';
import { IMAGE_PLAIN } from './image-plain.ts';
import { CARD_MANIFESTS } from './cards/index.ts';
import { LISTED_SET_MANIFESTS } from './sets/index.ts';
import { THUMBNAIL_MANIFESTS } from './thumbnails/index.ts';

/** A built-in pack: its manifest and what the application derives from it. */
export interface BuiltinPack {
  readonly manifest: StylePackManifest;
  /** What it needs, derived from the values it reads. */
  readonly needs: readonly StyleNeed[];
  /** What it reads of the items of its lists, noted by the same check. */
  readonly reads: StyleReads;
}

const MANIFESTS: readonly StylePackManifest[] = [
  SCORE_CLASSIC,
  SCORE_SMALL,
  ACCURACY_CLASSIC,
  ACCURACY_SMALL,
  COMBO_CLASSIC,
  COMBO_SMALL,
  COMBO_BOX,
  PROGRESS_CLASSIC,
  HEALTH_CLASSIC,
  KEYS_CLASSIC,
  KEYS_TRAIL,
  HIT_ERROR_GAME,
  HIT_ERROR_CLASSIC,
  HIT_ERROR_UR,
  JUDGEMENTS_CLASSIC,
  PP_CLASSIC,
  PP_PLAIN,
  PP_FC,
  PP_BOX,
  STARS_CLASSIC,
  BPM_CLASSIC,
  STRAIN_GRAPH_CLASSIC,
  STRAIN_GRAPH_AREA,
  LEADERBOARD_CLASSIC,
  LEADERBOARD_COMPACT,
  LEADERBOARD_AVATAR,
  LEADERBOARD_CARD,
  PLAYER_INFO_CLASSIC,
  MAP_INFO_BROADCAST,
  TEXT_PLAIN,
  IMAGE_PLAIN,
  HEALTH_AVATAR,
  ...LISTED_SET_MANIFESTS,
  ...CARD_MANIFESTS,
  ...THUMBNAIL_MANIFESTS,
];

/** The built-in packs, checked as a user's pack is; throws on the first one that is unsound. */
function checkedPacks(): readonly BuiltinPack[] {
  return MANIFESTS.map((manifest) => {
    const result = validateStylePack(manifest, ['style.json'], { allowBuiltin: true });
    if (!result.ok) {
      const first = result.errors[0]!;
      throw new Error(
        `The built-in style ${manifest.id} is unsound: ${first.path} ${first.message}`,
      );
    }
    const { manifest: checked, needs, reads } = result.pack;
    return { manifest: checked, needs, reads };
  });
}

/** The built-in packs, in the order the registry lists their styles: the one list of them. */
export const BUILTIN_PACKS: readonly BuiltinPack[] = checkedPacks();
