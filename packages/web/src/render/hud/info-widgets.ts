/**
 * The information widgets (`INFO_WIDGET_IDS`): pp, stars, BPM, strain graph, the beatmap's live
 * leaderboard, player info, health and progress. Like the other widgets they are `Widget`s placed
 * by a rectangle of the 1920x1080 frame, drawn in the widgets' look (white text, soft shadow,
 * the theme colour), and they draw only from the frame's state: `HudState.widgets`
 * (`widgetFrameAt`) and the fixed `HudState.widgetSources` it was worked out from, so the
 * preview and the video show the same; nothing shows while they are null.
 *
 * - `pp`: the current pp (`123pp`), with the FC pp below when it differs (`FC 140`); `—` when
 *   unknown.
 * - `stars`: the star rating so far, two decimals, in its star colour (`starColor`).
 * - `bpm`: the BPM as heard, rounded.
 * - `strainGraph`: the strain peaks as a filled curve (the skills summed, smoothed over 3
 *   sections), the played part tinted with the theme colour up to `strainPosition`.
 * - `leaderboard`: up to `rows` rows (5 by default) around the live row: rank, name, pp (or
 *   score), the live row highlighted; a row moving up slides over 300 ms.
 * - `playerInfo`: a badge with the initial (no profile picture yet), name, country, global rank,
 *   the play's mods.
 * - `health`: a bar of the engine's health (the skin's health bar is a separate element).
 * - `progress`: elapsed / total time and a bar (the skin's pie is separate).
 */

import type { InfoWidgetId } from '@ord/core';
import type { Widget, WidgetRect } from './widget.ts';
import { BpmWidget, HealthWidget, PpWidget, ProgressWidget, StarsWidget } from './widget-info.ts';
import { LeaderboardWidget } from './widget-leaderboard.ts';
import { PlayerInfoWidget } from './widget-player.ts';
import { StrainGraphWidget } from './widget-strain.ts';

/**
 * Where each information widget is by default and whether it shows: the layout editor demo's
 * defaults (pp, progress, player info and leaderboard shown; health and the strain graph
 * hidden), and stars and BPM (not in the demo) hidden below the player info.
 */
export const DEFAULT_INFO_WIDGETS: Readonly<
  Record<InfoWidgetId, { readonly rect: WidgetRect; readonly visible: boolean }>
> = {
  pp: { rect: { x: 1710, y: 134, width: 190, height: 40 }, visible: true },
  stars: { rect: { x: 24, y: 206, width: 130, height: 36 }, visible: false },
  bpm: { rect: { x: 164, y: 206, width: 130, height: 36 }, visible: false },
  strainGraph: { rect: { x: 560, y: 1000, width: 800, height: 60 }, visible: false },
  leaderboard: { rect: { x: 24, y: 290, width: 280, height: 216 }, visible: true },
  playerInfo: { rect: { x: 24, y: 126, width: 300, height: 72 }, visible: true },
  health: { rect: { x: 24, y: 24, width: 460, height: 14 }, visible: false },
  progress: { rect: { x: 24, y: 78, width: 340, height: 28 }, visible: true },
};

/** Options of the widgets that have any. */
export interface InfoWidgetOptions {
  /** Leaderboard rows shown, 3–10. */
  leaderboardRows?: number;
  /** Show the FC pp under the pp. */
  ppShowFc?: boolean;
  /**
   * The colour of a star rating (`#rrggbb`) for the stars widget: the interface's `starColor`,
   * which the renderer cannot import. White when absent.
   */
  starColour?: (stars: number) => string;
}

/** Creates one information widget at `rect`. */
export function createInfoWidget(
  id: InfoWidgetId,
  rect: WidgetRect,
  options: InfoWidgetOptions = {},
): Widget {
  switch (id) {
    case 'pp':
      return new PpWidget(rect, options.ppShowFc ?? true);
    case 'stars':
      return new StarsWidget(rect, options.starColour);
    case 'bpm':
      return new BpmWidget(rect);
    case 'strainGraph':
      return new StrainGraphWidget(rect);
    case 'leaderboard':
      return new LeaderboardWidget(rect, options.leaderboardRows);
    case 'playerInfo':
      return new PlayerInfoWidget(rect);
    case 'health':
      return new HealthWidget(rect);
    case 'progress':
      return new ProgressWidget(rect);
  }
}
