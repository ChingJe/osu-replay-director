/**
 * The marks the monitor's header shows about the frame at the playhead and the project: several
 * plays drawn at once (each is a playback of its own, so the video takes that many times as long
 * to export). Pure.
 */

import { clipLayers } from '@ord/core/edit';
import type { FramePlan } from '@ord/core/edit';
import { sessionReads } from '../../export/compose/session-reads.ts';

export interface Badge {
  readonly id: 'layers' | 'solo';
  readonly text: string;
  /** The end of `text` that a header too narrow for all of it leaves out. */
  readonly more?: string;
  /** What it means, for the tooltip. */
  readonly tip: string;
  /** A plain fact, drawn quietly, not a warning in the warning colour. */
  readonly neutral?: boolean;
}

/**
 * The marks for the frame `plan` of the playhead (null: none planned); `solo`
 * says whether any audio track is soloed (the preview then plays only those; the export ignores it).
 */
export function monitorBadges(plan: FramePlan | null, solo = false): Badge[] {
  const badges: Badge[] = [];
  if (solo) {
    badges.push({
      id: 'solo',
      text: 'SOLO · PREVIEW ONLY',
      more: ' · PREVIEW ONLY',
      tip: 'Only the soloed audio tracks play in the preview. The export ignores solo and mixes every track.',
    });
  }
  // Each playback of the replay is drawn on its own: a playfield and the HUD over it are one,
  // a HUD clip or a results card moved alone, away from its playfield partner, is another.
  const plays = sessionReads(clipLayers(plan?.layers ?? [])).size;
  if (plays >= 2) {
    badges.push({
      id: 'layers',
      text: `${plays} replays playing · ~${plays}× export work`,
      more: ` playing · ~${plays}× export work`,
      tip: `${plays} replays are drawn at once, so the export takes about ${plays} times the work. Each replay playing on screen is a playback of its own, drawn every frame. A playfield and the HUD over it share one; a clip moved alone, away from its partner, is another.`,
      neutral: true,
    });
  }
  return badges;
}
