/** When the home page video is asked for, played and paused. */

import { describe, expect, it } from 'vitest';
import { heroPlayback } from '../../site/.vitepress/hero-playback.ts';
import { startsAt } from '../../site/.vitepress/hero.ts';

/** A video element as far as the playback goes, and how often the file was asked for. */
function fakeVideo() {
  const video = {
    paused: true,
    preload: 'none',
    asked: 0,
    file: '',
    currentTime: 0,
    get src() {
      return video.file;
    },
    set src(value: string) {
      video.file = value;
      video.asked += 1;
    },
    getAttribute: () => (video.file === '' ? null : video.file),
    play() {
      video.paused = false;
      return Promise.resolve();
    },
    pause() {
      video.paused = true;
    },
  };
  return video;
}

function start(mayStart = true) {
  const element = fakeVideo();
  const state = { hidden: false, layout: 2 };
  const playback = heroPlayback({
    element,
    source: () => 'hero.mp4',
    layout: () => state.layout,
    hidden: () => state.hidden,
    mayStart,
  });
  return { element, state, playback };
}

describe('the home page video', () => {
  it('is asked for once the page has loaded and it is in view, and starts at its layout', () => {
    const { element, playback } = start();
    playback.seen(true);
    expect(element.asked).toBe(0);
    playback.pageLoaded();
    expect(element).toMatchObject({ asked: 1, paused: false, currentTime: startsAt(2) });
  });

  it('pauses out of view and in a tab behind, and goes on when back', () => {
    const { element, state, playback } = start();
    playback.pageLoaded();
    playback.seen(true);
    playback.seen(false);
    expect(element.paused).toBe(true);
    playback.seen(true);
    expect(element.paused).toBe(false);
    state.hidden = true;
    playback.update();
    expect(element.paused).toBe(true);
  });

  it('does not start again by itself once the reader paused it', () => {
    const { element, playback } = start();
    playback.pageLoaded();
    playback.seen(true);
    playback.toggle();
    playback.seen(false);
    playback.seen(true);
    expect(element.paused).toBe(true);
    playback.toggle();
    expect(element.paused).toBe(false);
  });

  it('waits for a button where it may not start by itself', () => {
    const { element, playback } = start(false);
    playback.pageLoaded();
    playback.seen(true);
    expect(element.asked).toBe(0);
    playback.jumpTo(3);
    expect(element).toMatchObject({ asked: 1, paused: true, currentTime: startsAt(3) });
    playback.toggle();
    expect(element.paused).toBe(false);
  });
});
