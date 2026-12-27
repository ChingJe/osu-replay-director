/** The vertical videos of the home page: what each screen is given and where it starts. */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { heroPlayback } from '../../site/.vitepress/hero-playback.ts';
import { SMALL_SCREEN } from '../../site/.vitepress/hero.ts';
import {
  VERTICAL_PICTURE,
  VERTICAL_SECONDS,
  VERTICAL_WIDE_WIDTH,
  verticalStartsAt,
} from '../../site/.vitepress/vertical.ts';

const css = readFileSync(
  path.join(import.meta.dirname, '../../site/.vitepress/theme/home.css'),
  'utf8',
);

describe('the vertical videos of the home page', () => {
  it('start at the layout asked for, a third of the stretch each', () => {
    const element = {
      paused: true,
      preload: 'none',
      src: '',
      currentTime: 0,
      getAttribute: () => element.src || null,
      play: () => Promise.resolve(),
      pause: () => undefined,
    };
    const playback = heroPlayback({
      element,
      source: () => 'home-vertical-720.mp4',
      layout: () => 1,
      hidden: () => false,
      mayStart: true,
      startsAt: verticalStartsAt,
    });
    playback.pageLoaded();
    playback.seen(true);
    expect(element.currentTime).toBeCloseTo(VERTICAL_SECONDS / 3, 1);
    playback.jumpTo(2);
    expect(element.currentTime).toBeCloseTo((2 * VERTICAL_SECONDS) / 3, 1);
  });

  it('are laid out by the style sheet as the screens take the files', () => {
    expect(css).toContain(`@media ${SMALL_SCREEN} {\n  .vertical {`);
    expect(css).toContain(`aspect-ratio: ${VERTICAL_WIDE_WIDTH} / ${VERTICAL_PICTURE.height};`);
  });
});
