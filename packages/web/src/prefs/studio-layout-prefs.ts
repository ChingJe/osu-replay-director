/**
 * How the user sized the studio's panels, as the prefs remember it: the library's and the
 * inspector's widths as shares of the window's width, the timeline's height as a share of its
 * height (so that they follow the window when it is resized), whether the timeline's tracks are
 * compact, which tab the timeline panel shows, and which sections of the library panel are
 * folded, and which kinds of marker the timeline's marker lane shows. A size that is null is the default.
 */

/** The kinds of marker the studio's marker lane can show, in the order its filter lists them. */
export const MARKER_KINDS = ['miss', 'sliderBreak', 'hit100', 'hit50'] as const;
export type MarkerKind = (typeof MARKER_KINDS)[number];

export interface StudioLayoutPrefs {
  readonly library: number | null;
  readonly inspector: number | null;
  readonly timeline: number | null;
  /** The timeline's tracks are low, with their names and labels on one line. */
  readonly compact: boolean;
  /** The timeline panel shows its Mixer tab (else the Timeline tab). */
  readonly mixer: boolean;
  /** The ids of the library panel's sections the user folded (all the others are open). */
  readonly closedBins: readonly string[];
  /** The kinds of marker the timeline's marker lane shows, in the filter's order, each once. */
  readonly markerKinds: readonly MarkerKind[];
}

export const DEFAULT_STUDIO_LAYOUT: StudioLayoutPrefs = Object.freeze({
  library: null,
  inspector: null,
  timeline: null,
  compact: false,
  mixer: false,
  closedBins: [],
  markerKinds: MARKER_KINDS,
});

/** The smallest and largest share a panel may be kept at. */
const SHARE = { min: 0.05, max: 0.7 } as const;

function share(value: unknown): number | null {
  return typeof value === 'number' && value >= SHARE.min && value <= SHARE.max ? value : null;
}

/** The most sections that are remembered as folded (the panel has far fewer). */
const MAX_CLOSED_BINS = 40;

function bins(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((id): id is string => typeof id === 'string' && id.length <= 40);
  return [...new Set(ids)].slice(0, MAX_CLOSED_BINS);
}

/** The kinds stored: the known ones, each once, in the filter's order; all when not a list. */
function kinds(value: unknown): readonly MarkerKind[] {
  if (!Array.isArray(value)) return MARKER_KINDS;
  return MARKER_KINDS.filter((kind) => value.includes(kind));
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
    mixer: source.mixer === true,
    closedBins: bins(source.closedBins),
    markerKinds: kinds(source.markerKinds),
  };
}
