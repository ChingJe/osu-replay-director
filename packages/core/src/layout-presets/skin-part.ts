/**
 * The skin part of a layout preset (`LayoutPresetParts.skin`) and the clips. A layout preset
 * keeps one skin and one gameplay look of each play; the playfield clips and game sound clips each
 * keep their own, so saving takes the first clip's and applying copies it into every clip of the play.
 */

import type { PlayfieldSeed } from '../edit/playfield-look.ts';
import type { GameplayLook } from '../export/job.ts';

/** The values every playfield clip and game sound clip takes when the skin part of a layout preset is applied. */
export function seedOfSkinPart(skinId: string, gameplay: Readonly<GameplayLook>): PlayfieldSeed {
  return {
    look: {
      skinId,
      cursorSize: gameplay.cursorSize,
      automaticCursorSize: gameplay.automaticCursorSize,
      hideHit300: gameplay.hideHit300,
      ignoreBeatmapColours: gameplay.ignoreBeatmapColours,
      ignoreBeatmapSkin: gameplay.ignoreBeatmapSkin,
    },
    ignoreBeatmapHitsounds: gameplay.ignoreBeatmapHitsounds,
  };
}

/** The gameplay look the skin part of a layout preset keeps for `seed` and the project's intro skip. */
export function gameplayOfSeed(seed: Readonly<PlayfieldSeed>, skipIntro: boolean): GameplayLook {
  const { look } = seed;
  return {
    cursorSize: look.cursorSize,
    automaticCursorSize: look.automaticCursorSize,
    hideHit300: look.hideHit300,
    skipIntro,
    ignoreBeatmapHitsounds: seed.ignoreBeatmapHitsounds,
    ignoreBeatmapColours: look.ignoreBeatmapColours,
    ignoreBeatmapSkin: look.ignoreBeatmapSkin,
  };
}
