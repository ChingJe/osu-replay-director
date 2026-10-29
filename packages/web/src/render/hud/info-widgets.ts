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

import { BUILTIN_ELEMENTS, INFO_WIDGET_IDS } from '@ord/core';
import type { InfoWidgetId } from '@ord/core';
import type { Widget, WidgetRect } from './widget.ts';
import { BpmWidget, HealthWidget, PpWidget, ProgressWidget, StarsWidget } from './widget-info.ts';
import { LeaderboardWidget } from './widget-leaderboard.ts';
import { PlayerInfoWidget } from './widget-player.ts';
import { StrainGraphWidget } from './widget-strain.ts';

/**
 * The default boxes and visibility of the application's widgets of `ids`, from the built-in
 * elements of core's layout (`BUILTIN_ELEMENTS`), which version 1 export jobs and the layout
 * share.
 */
export function builtinDefaults<Id extends string>(
  ids: readonly Id[],
): Readonly<Record<Id, { readonly rect: WidgetRect; readonly visible: boolean }>> {
  const defaults = {} as Record<Id, { readonly rect: WidgetRect; readonly visible: boolean }>;
  for (const id of ids) {
    const element = BUILTIN_ELEMENTS.find((entry) => entry.id === id);
    if (element?.rect == null) throw new Error(`${id} is not a widget of the layout`);
    defaults[id] = { rect: element.rect, visible: element.visible };
  }
  return defaults;
}

/**
 * Where each information widget is by default and whether it shows: pp, progress, player info
 * and leaderboard shown; health, the strain graph, and stars and BPM (below the player info)
 * hidden.
 */
export const DEFAULT_INFO_WIDGETS: Readonly<
  Record<InfoWidgetId, { readonly rect: WidgetRect; readonly visible: boolean }>
> = builtinDefaults(INFO_WIDGET_IDS);

/** Options of the widgets that have any. */
export interface InfoWidgetOptions {
  /** Leaderboard rows shown, 3–10. */
  leaderboardRows?: number;
  /** Show the FC pp under the pp. */
  ppShowFc?: boolean;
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
      return new StarsWidget(rect);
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
