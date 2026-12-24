/**
 * How the user sized the studio's panels, as the prefs remember it: the library's and the
 * inspector's widths as shares of the window's width, the timeline's height as a share of its
 * height (so that they follow the window when it is resized), whether the timeline's tracks are
 * compact, which tab the timeline panel shows, and which sections of the library panel are
 * folded, which parts of the inspector's style picker are open or folded,
 * which kinds of marker the timeline's marker lane shows, and which platform's covered areas the
 * monitor shows over a vertical video, with the numbers of the user's own ones. A size that is null is the default.
 */

import type { CoveredSides } from '@ord/core/edit';
import { PLATFORM_AREAS, storedCustomAreas } from '../geometry/platform-areas.ts';
import type { PlatformAreas } from '../geometry/platform-areas.ts';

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
  /**
   * Whether a part of the inspector's style picker is open (true) or folded (false), by the part's
   * key (see `style-fold.ts`); a part that is not listed takes its default.
   */
  readonly styleFolds: Readonly<Record<string, boolean>>;
  /** The kinds of marker the timeline's marker lane shows, in the filter's order, each once. */
  readonly markerKinds: readonly MarkerKind[];
  readonly platformAreas: PlatformAreas;
  /** The numbers of the platform areas `custom`; null until it is chosen once. */
  readonly customAreas: CoveredSides | null;
}

export const DEFAULT_STUDIO_LAYOUT: StudioLayoutPrefs = Object.freeze({
  library: null,
  inspector: null,
  timeline: null,
  compact: false,
  mixer: false,
  closedBins: [],
  styleFolds: {},
  markerKinds: MARKER_KINDS,
  platformAreas: 'off',
  customAreas: null,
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

const MAX_STYLE_FOLDS = 40;

/** Keys that versions up to 0.3 stored and nothing reads: they would use up the limit. */
const isUnreadFold = (key: string): boolean =>
  key === 'theme' || (key.startsWith('style:') && key !== 'style:thumbnail');

/** The remembered picker parts: keys of at most 40 characters with a true or false. */
function styleFolds(value: unknown): Readonly<Record<string, boolean>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const kept: Record<string, boolean> = {};
  for (const [key, open] of Object.entries(value)) {
    if (Object.keys(kept).length >= MAX_STYLE_FOLDS) break;
    if (typeof open === 'boolean' && key.length <= 40 && !isUnreadFold(key)) kept[key] = open;
  }
  return kept;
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
  const customAreas = storedCustomAreas(source.customAreas);
  const platformAreas = PLATFORM_AREAS.find(({ value }) => value === source.platformAreas)?.value;
  return {
    library: share(source.library),
    inspector: share(source.inspector),
    timeline: share(source.timeline),
    compact: source.compact === true,
    mixer: source.mixer === true,
    closedBins: bins(source.closedBins),
    styleFolds: styleFolds(source.styleFolds),
    markerKinds: kinds(source.markerKinds),
    platformAreas:
      platformAreas === undefined || (platformAreas === 'custom' && customAreas === null)
        ? 'off'
        : platformAreas,
    customAreas,
  };
}
