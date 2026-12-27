/** The vertical videos of the home page: one stretch of the replay in three of the layouts. */

export const VERTICAL_LAYOUTS = [
  { id: 'arc', name: 'Arc' },
  { id: 'hairline', name: 'Hairline' },
  { id: 'facet', name: 'Facet' },
] as const;

/** The length of the stretch. The small screens' video shows a third of it in each layout. */
export const VERTICAL_SECONDS = 10;
export const VERTICAL_SECONDS_PER_LAYOUT = VERTICAL_SECONDS / VERTICAL_LAYOUTS.length;

/** The file of the wide screens: the layouts side by side, with a gap the page paints over. Pixels. */
export const VERTICAL_PICTURE = { width: 540, height: 960, gap: 28 } as const;
export const VERTICAL_WIDE_WIDTH =
  VERTICAL_LAYOUTS.length * (VERTICAL_PICTURE.width + VERTICAL_PICTURE.gap) - VERTICAL_PICTURE.gap;

/** The files in `public/screenshots/`: the videos and the still pictures shown before them. */
export const VERTICAL_FILES = {
  video: 'home-vertical.mp4',
  smallVideo: 'home-vertical-720.mp4',
  still: 'home-vertical-wide.webp',
  smallStill: 'home-vertical.webp',
} as const;

/** A little past a cut, as `startsAt` of the other video. */
export const verticalStartsAt = (layout: number) => layout * VERTICAL_SECONDS_PER_LAYOUT + 0.02;
