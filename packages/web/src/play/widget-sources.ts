/**
 * Loads what the information widgets need about a play (`WidgetSources`): the pp of the play
 * (`pp.difficulty` and `pp.play` with `scoreSnapshots` of one run of the whole play), the
 * beatmap's tempo, and with the osu! API the beatmap's leaderboard (`osuApi.beatmap` then
 * `osuApi.leaderboard`, top 50) and the player's profile (`osuApi.user` by name). Every part is
 * optional: one that fails or is unavailable (no helper, no API, offline) stays null and the
 * playback goes on. The player calls it when a playback is loaded; the export calls it once per
 * job, so both show the same.
 */

import type {
  AppliedMod,
  Beatmap,
  GameEvent,
  OrdBridge,
  ProcessedBeatmap,
  RulesClient,
  WidgetSources,
} from '@ord/core';

export interface WidgetSourceInput {
  bridge: Pick<OrdBridge, 'invoke'>;
  /** The difficulty in the library (for the pp channels). */
  beatmapKey: { setId: string; md5: string };
  parsed: Beatmap;
  beatmap: ProcessedBeatmap;
  client: RulesClient;
  mods: readonly AppliedMod[];
  clockRate: number;
  introStart: number;
  /** Every event of one run of the whole play (`recordPlay(...).events`). */
  events: readonly GameEvent[];
  /** The replay's player name; "Auto" for Auto (no online lookup then). */
  playerName: string;
  failTime: number | null;
  /** Whether the osu! API is connected (`osuApi.status`); without it no online request is made. */
  online: boolean;
}

export function loadWidgetSources(input: WidgetSourceInput): Promise<WidgetSources> {
  void input;
  return Promise.reject(new Error('not implemented'));
}
