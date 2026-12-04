/** What a playback is loaded with besides its beatmap, and comparing two of them. */

/**
 * What a playback is loaded with: the skin, what of the beatmap's own look is left out, where the
 * play starts (the intro skip) and how the live renderer draws it (the cursor, the 300s). Inside
 * the studio the draw-only values are the player's whatever the project's clips say: each clip
 * draws with its own (`GameRenderer.setPlayLook`), so editing one never loads the playback again.
 */
export interface LoadLook {
  readonly skinId: string;
  readonly ignoreBeatmapSkin: boolean;
  readonly ignoreBeatmapColours: boolean;
  /** Whether the live player's hit sounds leave out the beatmap's samples. */
  readonly ignoreBeatmapHitsounds: boolean;
  readonly skipIntro: boolean;
  readonly cursorSize: number;
  readonly automaticCursorSize: boolean;
  readonly hideHit300: boolean;
}

/** Whether two looks load a playback the same way (the values are compared as they are). */
export function sameLook(a: LoadLook, b: LoadLook): boolean {
  return (
    a.skinId === b.skinId &&
    a.ignoreBeatmapSkin === b.ignoreBeatmapSkin &&
    a.ignoreBeatmapColours === b.ignoreBeatmapColours &&
    a.ignoreBeatmapHitsounds === b.ignoreBeatmapHitsounds &&
    a.skipIntro === b.skipIntro &&
    a.cursorSize === b.cursorSize &&
    a.automaticCursorSize === b.automaticCursorSize &&
    a.hideHit300 === b.hideHit300
  );
}
