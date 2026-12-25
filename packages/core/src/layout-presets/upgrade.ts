/**
 * Upgrading a layout preset that an earlier version saved (format version 1, written by 0.1.0 to
 * 0.2.2) to the current format. The content and the video it gives are the same; only the way
 * the clips keep their settings is the new one (see `project-format/upgrade.ts`): every clip,
 * every look of a new card and the thumbnail keep their own options, the options the application's
 * styles gained are written into them, what the clips rank the play among (their board
 * data) is the one the first leaderboard of the preset asked for, and the preset's theme is
 * written into each saved element clip, each look of a card and the thumbnail, and the
 * thumbnail's theme is given what its style drew with (`thumbnail/set-values.ts`).
 *
 * The saved clips have no place in a video yet, so the first leaderboard is found in an imagined
 * time line of the usual structure (cards before and after a play): the saved clips are laid
 * on it by their anchors and the first one that is on, then the lower track, is the one. The
 * preset has only one leaderboard in nearly every case, which makes any structure give the same.
 */

import { isPlainObject } from '../field-checks.ts';
import { resolveAnchors } from '../edit/preset-tracks.ts';
import type { ClipAnchor, TimelineStructure } from '../edit/preset-tracks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { addedOptionsStep } from '../stored-looks/added-options.ts';
import { presetWithoutFailureStyle } from '../stored-looks/failure-style.ts';
import { boardDataStep, firstBoardQuery } from '../project-format/board-data-upgrade.ts';
import type { StoredBoardClip } from '../project-format/board-data-upgrade.ts';
import { stepScenes, stepThumbnail, stepTracks } from '../stored-looks/stored-owners.ts';
import { partsWithThemes, partsWithThumbnailValues } from '../project-format/theme-step.ts';
import { upgradedStoredYoutube } from '../project-format/youtube-step.ts';

/** The structure the saved clips are laid on to find the first leaderboard: a minute of play between two cards. */
const IMAGINED: TimelineStructure = {
  gameplay: { start: 10_000, end: 70_000, playEnd: 70_000 },
  scenes: {
    playerCard: { start: 0, end: 5_000 },
    beatmapCard: { start: 5_000, end: 10_000 },
    results: { start: 70_000, end: 80_000 },
  },
  videoEnd: 80_000,
};

/** The leaderboard clips of the saved video tracks that are on, with their imagined starts. */
function savedLeaderboards(tracks: unknown): StoredBoardClip[] {
  if (!isPlainObject(tracks) || !Array.isArray(tracks.video)) return [];
  return tracks.video.flatMap((track: unknown, trackIndex): StoredBoardClip[] => {
    if (!isPlainObject(track) || track.disabled === true || !Array.isArray(track.clips)) return [];
    return track.clips.flatMap((clip: unknown): StoredBoardClip[] => {
      if (
        !isPlainObject(clip) ||
        clip.kind !== 'element' ||
        clip.type !== 'leaderboard' ||
        clip.disabled === true ||
        typeof clip.styleId !== 'string' ||
        !isPlainObject(clip.options) ||
        !isPlainObject(clip.timing)
      ) {
        return [];
      }
      const place = resolveAnchors(IMAGINED, {
        start: clip.timing.start as ClipAnchor,
        end: { duration: 1 },
      });
      // A clip anchored to a card the imagined time line lacks has no place: it comes last.
      const start = place?.start ?? Number.MAX_SAFE_INTEGER;
      return [{ start, trackIndex, styleId: clip.styleId, options: clip.options }];
    });
  });
}

/**
 * `audio` (the saved sound tracks) without the levels of the game sound that version 1 kept on a
 * track: the clips of game sound are not saved in a preset, so no clip is left to take them.
 */
function withoutTrackStems(audio: unknown): unknown {
  if (!Array.isArray(audio)) return audio;
  return audio.map((entry: unknown) => {
    if (!isPlainObject(entry) || !('stems' in entry)) return entry;
    const { stems: _stems, ...rest } = entry;
    return rest;
  });
}

/**
 * The preset `value` (the whole file, format version 1) as a version 2 file: the very value when
 * it is not shaped like a preset.
 */
export function upgradeLayoutPreset(value: unknown, styles: StyleRegistry): unknown {
  if (!isPlainObject(value) || !isPlainObject(value.parts)) return value;
  const { parts } = value;
  const complete = addedOptionsStep(styles);
  const tracks = isPlainObject(parts.tracks)
    ? {
        ...parts.tracks,
        video: stepTracks(parts.tracks.video, complete),
        ...('audio' in parts.tracks ? { audio: withoutTrackStems(parts.tracks.audio) } : {}),
      }
    : parts.tracks;
  const query = firstBoardQuery(styles, savedLeaderboards(tracks));
  const write = boardDataStep(styles, query);
  const both = (look: Parameters<typeof complete>[0]) =>
    write({ ...look, options: complete(look) });
  const next: Record<string, unknown> = { ...parts };
  if (isPlainObject(tracks)) next.tracks = { ...tracks, video: stepTracks(tracks.video, write) };
  if ('scenes' in parts) next.scenes = stepScenes(parts.scenes, both);
  if (isPlainObject(parts.thumb)) {
    // The values typed for the thumbnail's tokens belong to one play: a version 1 preset may hold
    // some, which applying it ignored, and the version 2 file holds none.
    const thumb = stepThumbnail(parts.thumb, both) as Record<string, unknown>;
    next.thumb = 'fields' in thumb ? { ...thumb, fields: {} } : thumb;
  }
  if ('youtube' in parts) next.youtube = upgradedStoredYoutube(parts.youtube);
  const upgraded = { ...value, version: 2, parts: partsWithThumbnailValues(partsWithThemes(next)) };
  return presetWithoutFailureStyle(upgraded);
}
