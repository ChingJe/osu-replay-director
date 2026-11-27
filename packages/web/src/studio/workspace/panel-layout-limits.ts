/**
 * How big the studio's panels may be, as pure arithmetic: the smallest size of each panel, the most
 * a border may take given the window and the other panels, and the conversion between a size in
 * pixels and the share of the window the prefs keep.
 */

import type { StudioLayoutPrefs } from '../../prefs/studio-layout-prefs.ts';

/** The smallest size of each panel, CSS pixels. */
export const PANEL_MIN = Object.freeze({
  /** A side panel's width. */
  side: 200,
  /** The monitor's height (its picture, its title and the controls under it). */
  monitor: 240,
  /** The timeline's height: its head, the ruler and two tracks. */
  timeline: 180,
});

/** The widest a side panel may be, as a share of the window. */
const SIDE_MAX_SHARE = 0.4;
/** What the monitor keeps of the width and the height besides its own picture, pixels. */
const MONITOR_CHROME = Object.freeze({ width: 320, height: 130 });
/** The width the other side panel is taken to have when the user did not size it (its default, about). */
const DEFAULT_OTHER_SIDE = PANEL_MIN.side + 50;

/** The borders that can be dragged. */
export type Border = 'library' | 'inspector' | 'timeline';

/** The window's size, pixels. */
export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

/** The smallest and largest size, pixels, the panel of `border` may have in a window `screen`. */
export function borderLimits(
  border: Border,
  screen: ScreenSize,
  layout: StudioLayoutPrefs,
): { min: number; max: number } {
  if (border === 'timeline') {
    return {
      min: PANEL_MIN.timeline,
      max: Math.max(PANEL_MIN.timeline, screen.height - PANEL_MIN.monitor - MONITOR_CHROME.height),
    };
  }
  // The other side panel and the monitor's width are kept.
  const other = layout[border === 'library' ? 'inspector' : 'library'];
  const otherWidth = other === null ? DEFAULT_OTHER_SIDE : other * screen.width;
  return {
    min: PANEL_MIN.side,
    max: Math.max(
      PANEL_MIN.side,
      Math.min(screen.width * SIDE_MAX_SHARE, screen.width - otherWidth - MONITOR_CHROME.width),
    ),
  };
}

/** The whole the share of `border` is of: the window's height for the timeline, its width otherwise. */
const wholeOf = (border: Border, screen: ScreenSize): number =>
  border === 'timeline' ? screen.height : screen.width;

/** The panel's size in pixels for a kept `share`, within its limits. */
export function sizeOfShare(
  border: Border,
  share: number,
  screen: ScreenSize,
  layout: StudioLayoutPrefs,
): number {
  const { min, max } = borderLimits(border, screen, layout);
  return Math.round(Math.min(max, Math.max(min, share * wholeOf(border, screen))));
}

/** The share to keep for a panel dragged to `size` pixels, within its limits. */
export function shareOfSize(
  border: Border,
  size: number,
  screen: ScreenSize,
  layout: StudioLayoutPrefs,
): number {
  const { min, max } = borderLimits(border, screen, layout);
  return Math.min(max, Math.max(min, size)) / wholeOf(border, screen);
}
