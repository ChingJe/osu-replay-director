/**
 * The part of the video an export writes: the studio's In and Out marks are on the project's frame
 * grid, but a job's range must start on a frame of the video it writes, whose rate the export
 * dialog can change. The range is put on that grid: its start moves to the first frame at or after it and its end
 * is kept (at least one frame after the start, and within the video).
 */

/** A part of the video, video ms. */
export interface VideoRange {
  readonly start: number;
  readonly end: number;
}

/** The marks as a range (the video's length is `end`); null when neither mark is set or they leave nothing. */
export function markedRange(marks: {
  readonly in: number | null;
  readonly out: number | null;
  readonly end: number;
}): VideoRange | null {
  if (marks.in === null && marks.out === null) return null;
  const start = marks.in ?? 0;
  const end = Math.min(marks.out ?? marks.end, marks.end);
  return end > start ? { start, end } : null;
}

/**
 * `range` with its start on the frame grid of `fps`, and whether that moved it. `videoEnd` is the
 * video's length: a start at or after it goes to the last frame before.
 */
export function rangeOnGrid(
  range: VideoRange,
  fps: number,
  videoEnd: number,
): { range: VideoRange; moved: boolean } {
  const frame = 1000 / fps;
  // The first frame at or after the start: what is written never begins before the In mark.
  let frames = Math.ceil(range.start / frame - 1e-6);
  if (frames * frame >= videoEnd) frames = Math.max(0, Math.ceil(videoEnd / frame) - 1);
  const start = (frames * 1000) / fps;
  const end = Math.min(videoEnd, Math.max(range.end, start + frame));
  return {
    range: { start, end },
    moved: Math.abs(start - range.start) > 1e-6,
  };
}
