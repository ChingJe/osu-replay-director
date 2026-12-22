/** The most pixels the shorter side of the picture has while the preview plays. */
export const PREVIEW_SHORT_SIDE = 1080;

/** The size the video plays at: its own, or the same shape at `PREVIEW_SHORT_SIDE` when larger. */
export function previewSize({ width, height }: Readonly<{ width: number; height: number }>): {
  width: number;
  height: number;
} {
  const scale = PREVIEW_SHORT_SIDE / Math.min(width, height);
  if (scale >= 1) return { width, height };
  // Even sides, as the video's own sizes are.
  const even = (side: number): number => Math.round((side * scale) / 2) * 2;
  return { width: even(width), height: even(height) };
}
