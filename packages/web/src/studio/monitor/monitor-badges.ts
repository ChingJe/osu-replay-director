/**
 * The marks the monitor's header shows about the frame at the playhead and the project: several
 * plays drawn at once (each is a playback of its own, so the video takes that many times as long
 * to export), a draw priority that makes the order differ from the track list's, and tracks hidden
 * in the preview only. Pure.
 */

import { clipLayers } from '@ord/core/edit';
import type { EditTimeline, FramePlan } from '@ord/core/edit';

export interface Badge {
  readonly id: 'layers' | 'priority' | 'hidden' | 'solo';
  readonly text: string;
  /** What it means, for the tooltip. */
  readonly tip: string;
  /** A plain fact, drawn quietly, not a warning in the warning colour. */
  readonly neutral?: boolean;
}

/**
 * The marks for `timeline` and the frame `plan` of the playhead (null: none planned); `solo`
 * says whether any audio track is soloed (the preview then plays only those; the export ignores it).
 */
export function monitorBadges(
  timeline: Readonly<EditTimeline>,
  plan: FramePlan | null,
  solo = false,
): Badge[] {
  const badges: Badge[] = [];
  if (solo) {
    badges.push({
      id: 'solo',
      text: 'SOLO · PREVIEW ONLY',
      tip: 'Only the soloed audio tracks play in the preview. The export ignores solo and mixes every track.',
    });
  }
  // Each playback of the replay is drawn on its own: a playfield and the HUD over it are one,
  // a HUD clip moved alone, away from its playfield partner, is another.
  const sessions = new Set<string>();
  for (const layer of clipLayers(plan?.layers ?? [])) {
    if (layer.kind === 'play') sessions.add(layer.session);
    else if (layer.kind === 'element' && layer.data.kind === 'replay') {
      sessions.add(layer.data.session);
    }
  }
  const plays = sessions.size;
  if (plays >= 2) {
    badges.push({
      id: 'layers',
      text: `${plays} replays playing · ~${plays}× export work`,
      tip: `${plays} replays are drawn at once, so the export takes about ${plays} times the work. Each replay playing on screen is a playback of its own, drawn every frame. A playfield and the HUD over it share one; a clip moved alone, away from its partner, is another.`,
      neutral: true,
    });
  }
  if (timeline.video.some((track) => track.priority !== null)) {
    badges.push({
      id: 'priority',
      text: 'DRAW PRIORITY ON',
      tip: 'At least one video track has a draw priority, so the drawing order is not just the track order. Open Draw order in the timeline bar to see it.',
    });
  }
  if (timeline.video.some((track) => track.hidden)) {
    badges.push({
      id: 'hidden',
      text: 'TRACKS HIDDEN IN PREVIEW',
      tip: 'Hidden tracks are still in the export.',
    });
  }
  return badges;
}
