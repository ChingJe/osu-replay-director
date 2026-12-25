/** The website's values of the beatmap as a card shows them: the data's, with the card's own on top. */

import type { OsuBeatmap, OsuRankStatus } from '../api-osu.ts';
import { zonedDateToken } from '../text.ts';
import type { BeatmapOverrides } from '../styles/beatmap-overrides.ts';

export interface BeatmapValues {
  readonly status: OsuRankStatus | null;
  readonly favourites: number | null;
  readonly playCount: number | null;
  /** `YYYY-MM-DD`. */
  readonly rankedDate: string | null;
}

const UNDATED: ReadonlySet<OsuRankStatus> = new Set(['pending', 'wip', 'graveyard']);

// Only a status typed on the card leaves the date out: the website's is shown with the date it gave.
function websiteDate(
  own: Readonly<BeatmapOverrides> | undefined,
  online: Readonly<OsuBeatmap> | null,
  utcOffset: number | null,
): string | null {
  if (own?.status !== undefined && UNDATED.has(own.status)) return null;
  return online?.rankedDate == null ? null : zonedDateToken(online.rankedDate, utcOffset);
}

export function beatmapValues(
  own: Readonly<BeatmapOverrides> | undefined,
  online: Readonly<OsuBeatmap> | null,
  utcOffset: number | null = null,
): BeatmapValues {
  return {
    status: own?.status ?? online?.status ?? null,
    favourites: own?.favourites ?? online?.favouriteCount ?? null,
    playCount: own?.playCount ?? online?.playCount ?? null,
    rankedDate: own?.rankedDate ?? websiteDate(own, online, utcOffset),
  };
}
