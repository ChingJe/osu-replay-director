/** The video at the top of the home page, as the page plays it and the script makes it. */

export const HERO_SECONDS_PER_LAYOUT = 2.8;

/** The layout the still picture shows and the video starts at. */
export const HERO_STARTS_AT = 'Arc';

/** The screens that take the 720p video and the small still picture; the others take 1080p. */
export const SMALL_SCREEN = '(max-width: 731px), (max-width: 960px) and (max-resolution: 1.29dppx)';

/** The files of the home video in `public/screenshots/`, and of the still picture shown before it. */
export const HERO_FILES = {
  video: 'hero.mp4',
  smallVideo: 'hero-720.mp4',
  still: 'hero-1920.webp',
  smallStill: 'hero.webp',
} as const;

/** A little past a cut, so that the frame shown is the new layout's. */
const PAST_THE_CUT_S = 0.02;

export const startsAt = (layout: number) => layout * HERO_SECONDS_PER_LAYOUT + PAST_THE_CUT_S;
