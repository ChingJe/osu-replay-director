import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeStoryboard } from '@ord/core';
import { StoryboardViews } from '../src/export/compose/storyboard-views.ts';
import type { StoryboardSource } from '../src/render/storyboard/storyboard-source.ts';

function sourceOf(): StoryboardSource {
  const storyboard = decodeStoryboard(
    [
      '[Events]',
      'Sprite,Background,Centre,"a.png",0,0',
      ' F,0,0,1000,1',
      ' T,HitObjectHit',
      '  MX,0,0,100,0,1',
      '  MY,0,0,100,0,1',
    ].join('\n'),
  );
  return { storyboard } as StoryboardSource;
}

const playOf = (hits: number) => ({
  storyboardTriggers: { hits: Array.from({ length: hits }, (_, i) => i), sounds: [] },
});

describe('when the triggers of a storyboard fire', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is one schedule for a play, and none without a storyboard or without its events', () => {
    const views = new StoryboardViews();
    const source = sourceOf();
    const play = playOf(1000);
    const schedule = views.schedule(source, play);
    expect(schedule).toBeDefined();
    expect(views.schedule(source, play)).toBe(schedule);
    expect(views.schedule(source, {})).toBeUndefined();
    expect(views.schedule(null, play)).toBeUndefined();
  });

  it('is none when they come to too much, which the log says once for a storyboard', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    const source = sourceOf();
    const play = playOf(250_001);
    // The preview and an export of one window each have their own.
    for (const views of [new StoryboardViews(), new StoryboardViews()]) {
      expect(views.schedule(source, play)).toBeUndefined();
      expect(views.schedule(source, play)).toBeUndefined();
    }
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('triggers of the storyboard'));
  });
});
