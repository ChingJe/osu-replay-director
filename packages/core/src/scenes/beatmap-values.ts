/** The website's values of the beatmap as a card shows them: the data's, with the card's own on top. */

import type { OsuBeatmap, OsuRankStatus } from '../api-osu.ts';
import { localDateToken } from '../text.ts';
import type { BeatmapOverrides } from '../styles/beatmap-overrides.ts';

export interface BeatmapValues {
  readonly status: OsuRankStatus | null;
  readonly favourites: number | null;
  readonly playCount: number | null;
  /** `YYYY-MM-DD`. */
  readonly rankedDate: string | null;
}

export function beatmapValues(
  own: Readonly<BeatmapOverrides> | undefined,
  online: Readonly<OsuBeatmap> | null,
): BeatmapValues {
  return {
    status: own?.status ?? online?.status ?? null,
    favourites: own?.favourites ?? online?.favouriteCount ?? null,
    playCount: own?.playCount ?? online?.playCount ?? null,
    rankedDate:
      own?.rankedDate ?? (online?.rankedDate == null ? null : localDateToken(online.rankedDate)),
  };
}
