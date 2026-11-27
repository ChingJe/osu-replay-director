import { describe, expect, it } from 'vitest';
import { DEFAULT_STUDIO_LAYOUT } from '../src/prefs/studio-layout-prefs.ts';
import {
  PANEL_MIN,
  borderLimits,
  shareOfSize,
  sizeOfShare,
} from '../src/studio/workspace/panel-layout-limits.ts';
import { hideUntilFits } from '../src/studio/timeline/toolbar-fit.ts';

const FULL = { width: 1920, height: 1080 };
const SMALL = { width: 1280, height: 720 };

describe('the panels’ limits', () => {
  it('keep a side panel between its smallest width and 40 % of the window', () => {
    expect(borderLimits('library', FULL, DEFAULT_STUDIO_LAYOUT)).toEqual({
      min: PANEL_MIN.side,
      max: 768,
    });
    // The other side's share leaves room for the monitor: 1920 − 0.35 × 1920 − 320 = 928 > 768.
    expect(borderLimits('library', FULL, { ...DEFAULT_STUDIO_LAYOUT, inspector: 0.35 }).max).toBe(
      768,
    );
    expect(borderLimits('inspector', SMALL, { ...DEFAULT_STUDIO_LAYOUT, library: 0.4 }).max).toBe(
      448,
    );
  });

  it('keep the monitor’s height and the timeline’s smallest height', () => {
    const { min, max } = borderLimits('timeline', SMALL, DEFAULT_STUDIO_LAYOUT);
    expect(min).toBe(PANEL_MIN.timeline);
    expect(max).toBe(720 - PANEL_MIN.monitor - 130);
    // A window too small for both still gives the smallest timeline.
    expect(borderLimits('timeline', { width: 800, height: 300 }, DEFAULT_STUDIO_LAYOUT).max).toBe(
      PANEL_MIN.timeline,
    );
  });
});

describe('a size and the share the prefs keep', () => {
  it('are shares of the width for the side panels and of the height for the timeline', () => {
    expect(shareOfSize('library', 384, FULL, DEFAULT_STUDIO_LAYOUT)).toBeCloseTo(0.2, 6);
    expect(shareOfSize('timeline', 540, FULL, DEFAULT_STUDIO_LAYOUT)).toBeCloseTo(0.5, 6);
  });

  it('follow the window: the same share is a smaller panel in a smaller window', () => {
    const share = shareOfSize('library', 384, FULL, DEFAULT_STUDIO_LAYOUT);
    expect(sizeOfShare('library', share, FULL, DEFAULT_STUDIO_LAYOUT)).toBe(384);
    expect(sizeOfShare('library', share, SMALL, DEFAULT_STUDIO_LAYOUT)).toBe(256);
  });

  it('are clamped to the smallest and largest size, in both directions', () => {
    expect(sizeOfShare('library', 0.05, SMALL, DEFAULT_STUDIO_LAYOUT)).toBe(PANEL_MIN.side);
    expect(sizeOfShare('library', 0.7, SMALL, DEFAULT_STUDIO_LAYOUT)).toBe(512);
    expect(shareOfSize('library', 10, FULL, DEFAULT_STUDIO_LAYOUT)).toBeCloseTo(200 / 1920, 6);
    expect(shareOfSize('timeline', 5000, FULL, DEFAULT_STUDIO_LAYOUT)).toBeCloseTo(
      (1080 - PANEL_MIN.monitor - 130) / 1080,
      6,
    );
  });
});

describe('which toolbar buttons move into the menu', () => {
  // Orders as the toolbar had them: HUD 1, a button 2, Into sync 3, Preview 4, Ungroup 5,
  // Group 6, Link 7, Loop 8; the buttons that always stay have none (0).
  const orders = [0, 8, 7, 3, 6, 5, 0, 2, 4, 1];

  it('hides nothing when the line fits', () => {
    expect([...hideUntilFits(orders, () => true)]).toEqual([]);
  });

  it('hides the least used first, one at a time, until the line fits', () => {
    // The line fits once three buttons are out.
    const hidden = hideUntilFits(orders, (set) => set.size >= 3);
    expect([...hidden].map((index) => orders[index])).toEqual([1, 2, 3]);
  });

  it('never hides the buttons that always stay, even when nothing helps', () => {
    const hidden = hideUntilFits(orders, () => false);
    expect(hidden.size).toBe(8);
    expect([...hidden].every((index) => orders[index]! > 0)).toBe(true);
    expect([...hidden].map((index) => orders[index])).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
