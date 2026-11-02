/**
 * How the user sized the studio's panels, as the prefs remember it: the library's and the
 * inspector's widths as shares of the window's width, the timeline's height as a share of its
 * height (so that they follow the window when it is resized), and whether the timeline's tracks are
 * compact. A size that is null is the default.
 */

export interface StudioLayoutPrefs {
  readonly library: number | null;
  readonly inspector: number | null;
  readonly timeline: number | null;
  /** The timeline's tracks are low, with their names and labels on one line. */
  readonly compact: boolean;
}

export const DEFAULT_STUDIO_LAYOUT: StudioLayoutPrefs = Object.freeze({
  library: null,
  inspector: null,
  timeline: null,
  compact: false,
});

/** The smallest and largest share a panel may be kept at. */
const SHARE = { min: 0.05, max: 0.7 } as const;

function share(value: unknown): number | null {
  return typeof value === 'number' && value >= SHARE.min && value <= SHARE.max ? value : null;
}

/** The stored layout: each field that is not valid takes its default. */
export function parseStudioLayout(value: unknown): StudioLayoutPrefs {
  const source =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return {
    library: share(source.library),
    inspector: share(source.inspector),
    timeline: share(source.timeline),
    compact: source.compact === true,
  };
}
