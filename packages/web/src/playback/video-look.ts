/**
 * How the player's video looks around the play, as the preview draws it and an export of it
 * renders it: the default layout and the classic theme with the accent the export settings
 * give the scenes. (The studio will edit both.)
 */

import { classicThemeWithAccent, defaultLayout } from '@ord/core';
import type { VideoLayout } from '@ord/core';
import type { Prefs } from '../prefs.ts';
import type { VideoLook } from '../render/types.ts';

/**
 * The layout of what the player shows: the default layout, or, while the player hides the HUD
 * (H), every element but the playfield hidden, so that the video shows what the preview does.
 */
export function playerLayout(hudHidden: boolean): VideoLayout {
  const layout = defaultLayout();
  if (hudHidden) {
    for (const element of layout.elements) element.visible = element.type === 'playfield';
  }
  return layout;
}

/**
 * The look the preview draws: the default layout (the "hide UI" toggle hides the HUD as a
 * whole) and the classic theme with the export settings' accent.
 */
export function playerVideoLook(prefs: Pick<Prefs, 'export'>): VideoLook {
  return { layout: playerLayout(false), theme: classicThemeWithAccent(prefs.export.scenes.accent) };
}
