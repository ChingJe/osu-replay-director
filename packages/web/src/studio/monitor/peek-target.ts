/**
 * Which frame of a file the monitor shows while a clip's start or end is dragged on the time line,
 * the frame at the clip's new in point, or at its new out point. Worked out from the edit in
 * progress against the committed time line, so that every way of changing the in or out point
 * shows it, and a drag that only moves a clip shows nothing.
 */

import { currentStyles } from '../../render/pack/installed-packs.ts';
import { clickedClips, elementClipFile } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';

/** What to show: a frame of the file `sha256`. */
export interface PeekTarget {
  readonly sha256: string;
  readonly clip: string;
  /** In-point: the clip's first frame; Out-point: its last. */
  readonly kind: 'In-point' | 'Out-point';
  /** The source time the clip now starts or ends at, ms: what the label says. */
  readonly at: number;
  /** The time of the frame shown, ms of the file. */
  readonly frame: number;
}

/** The element clips with a video file, by id: the clip and the file it plays. */
function videoClips(
  timeline: Readonly<EditTimeline>,
  isVideo: (sha256: string) => boolean,
): Map<string, { clip: ElementClip; sha256: string }> {
  const found = new Map<string, { clip: ElementClip; sha256: string }>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element') continue;
      const file = clip.type === 'video' ? elementClipFile(clip, currentStyles()) : null;
      if (file !== null && isVideo(file)) found.set(clip.id, { clip, sha256: file });
    }
  }
  return found;
}

/**
 * The frame to show for the edit `after` of `before`; null when no video clip's in or out point
 * changed. A clip whose in point changed shows its in point (a trim of its start); one
 * whose length changed shows its out point. With several, the one selected last. `held`: the
 * clip whose edge is dragged with others': only it and the clips linked to it are shown.
 */
export function peekTarget(
  before: Readonly<EditTimeline>,
  after: Readonly<EditTimeline>,
  isVideo: (sha256: string) => boolean,
  selected: readonly string[],
  frameMs: number,
  held: string | null = null,
): PeekTarget | null {
  // The pressed clip comes last: of its link it is the one shown.
  const among = held === null ? null : clickedClips(before, held, false);
  const picked = among ?? selected;
  const was = videoClips(before, isVideo);
  const targets: PeekTarget[] = [];
  for (const [id, { clip, sha256 }] of videoClips(after, isVideo)) {
    const old = was.get(id)?.clip;
    if (old === undefined || among?.includes(id) === false) continue;
    if (clip.media.inPoint !== old.media.inPoint) {
      const at = clip.media.inPoint;
      targets.push({ sha256, clip: id, kind: 'In-point', at, frame: at });
    } else if (clip.duration !== old.duration) {
      const at = clip.media.inPoint + clip.duration * clip.media.speed;
      targets.push({ sha256, clip: id, kind: 'Out-point', at, frame: Math.max(0, at - frameMs) });
    }
  }
  const last = (target: PeekTarget): number => picked.lastIndexOf(target.clip);
  return targets.sort((a, b) => last(b) - last(a))[0] ?? null;
}
