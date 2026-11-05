/** The layout and time line the preview shows keep their identity until the project or the hiding changes. */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { ShownVideoCache } from '../src/studio/preview/shown-video.ts';
import { newTimeline } from './project-fixtures.ts';

describe('the video the preview shows', () => {
  it('is the project’s own while the HUD is shown', () => {
    const layout = defaultLayout();
    const timeline = newTimeline(layout);
    const shown = new ShownVideoCache().of(layout, timeline, false);
    expect(shown.layout).toBe(layout);
    expect(shown.timeline).toBe(timeline);
  });

  it('keeps the same objects while the HUD is hidden, until something changes', () => {
    const layout = defaultLayout();
    const timeline = newTimeline(layout);
    const cache = new ShownVideoCache();
    const first = cache.of(layout, timeline, true);
    expect(first.layout).not.toBe(layout);
    expect(first.layout.elements.filter((element) => element.visible)).not.toHaveLength(
      layout.elements.filter((element) => element.visible).length,
    );
    expect(cache.of(layout, timeline, true)).toBe(first);
    // Showing the HUD and hiding it again, or an edit, makes them anew.
    expect(cache.of(layout, timeline, false).layout).toBe(layout);
    expect(cache.of(layout, timeline, true)).not.toBe(first);
    expect(cache.of(layout, newTimeline(layout), true).timeline).not.toBe(first.timeline);
  });
});
