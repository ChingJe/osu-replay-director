/** The safe areas of the monitor: the title and action areas of a 16:9 video, what the platforms cover of a 9:16 one. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameShape } from '@ord/core';
import { COVERED_BY_ANY } from '@ord/core/edit';
import { coveredAreaOf } from '../src/geometry/platform-areas.ts';
import type { PlatformAreas } from '../src/geometry/platform-areas.ts';
import { snapLines, frameLines } from '../src/geometry/snapping.ts';
import { DEFAULT_STUDIO_LAYOUT } from '../src/prefs/studio-layout-prefs.ts';
import { Monitor } from '../src/studio/monitor/monitor.ts';
import { MonitorHeader } from '../src/studio/monitor/monitor-header.ts';
import type { HeaderMarks } from '../src/studio/monitor/monitor-header.ts';
import { MonitorView } from '../src/studio/monitor/monitor-view.ts';
import type { MonitorZoom } from '../src/studio/monitor/monitor-zoom.ts';
import { StudioLayout } from '../src/studio/workspace/panel-layout.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { T, newState, project, targetsOf } from './monitor-fixtures.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function monitor(shape: FrameShape, platforms: PlatformAreas) {
  const video = { shape, platforms };
  const host = new FakeElement('div');
  const view = new MonitorView(host as never, {
    shape: () => video.shape,
    coveredArea: () => coveredAreaOf(video.platforms),
  });
  const layer = host.querySelector('[data-studio="safe-areas"]')!;
  return {
    video,
    view,
    layer,
    /** The shapes drawn, as [left, top, width, height] in pixels of a `width` × `height` frame. */
    shapes: (width: number, height: number) =>
      layer.children.map(({ style }) =>
        [
          [style.left, width],
          [style.top, height],
          [style.width, width],
          [style.height, height],
        ].map(([share, side]) =>
          Math.round((Number.parseFloat(share as string) * Number(side)) / 100),
        ),
      ),
  };
}

describe('the safe areas drawn over the picture', () => {
  it('are the title and action areas in a horizontal video, whatever the platforms', () => {
    const { view, layer, shapes } = monitor('horizontal', 'tiktok');
    view.drawSafeAreas();
    expect(layer.hidden).toBe(true);
    view.setSafeAreas(true);
    expect(layer.hidden).toBe(false);
    expect(layer.children.map((area) => [area.className, area.getAttribute('title')])).toEqual([
      ['studio-safe__area', 'Title safe'],
      ['studio-safe__area', 'Action safe'],
    ]);
    expect(layer.children.map(({ style }) => style)).toEqual([
      { left: '5%', top: '5%', width: '90%', height: '90%' },
      expect.objectContaining({ width: '93%', height: '93%' }),
    ]);
    expect(shapes(1920, 1080)[0]).toEqual([96, 54, 1728, 972]);
  });

  it('are what the chosen platform covers in a vertical video', () => {
    const { view, video, layer, shapes } = monitor('vertical', 'shorts');
    view.drawSafeAreas();
    expect(layer.hidden).toBe(false);
    expect(shapes(1080, 1920)).toEqual([
      [0, 0, 1080, 185],
      [0, 1610, 1080, 310],
      [0, 185, 55, 1425],
      [1025, 185, 55, 1425],
      [900, 940, 125, 670],
    ]);
    video.platforms = 'tiktok';
    view.drawSafeAreas();
    expect(shapes(1080, 1920)).toEqual([
      [0, 0, 1080, 220],
      [0, 1630, 1080, 290],
      [0, 220, 45, 1410],
      [1035, 220, 45, 1410],
      [890, 790, 145, 840],
    ]);
    video.platforms = 'reels';
    view.drawSafeAreas();
    expect(shapes(1080, 1920)).toEqual([
      [0, 0, 1080, 230],
      [0, 1590, 1080, 330],
      [0, 230, 60, 1360],
      [1020, 230, 60, 1360],
      [880, 830, 140, 760],
    ]);
    // Everything any of them covers: free are x 60–1020 and y 230–1590, but for the buttons.
    video.platforms = 'all';
    view.drawSafeAreas();
    expect(shapes(1080, 1920)).toEqual([
      [0, 0, 1080, 230],
      [0, 1590, 1080, 330],
      [0, 230, 60, 1360],
      [1020, 230, 60, 1360],
      [880, 790, 140, 800],
    ]);
    expect(COVERED_BY_ANY.buttons).toEqual({ left: 880, top: 790, bottom: 1920 });
    video.platforms = 'off';
    view.drawSafeAreas();
    expect(layer.hidden).toBe(true);
  });

  it('follow the project to one of the other shape', () => {
    const { view, video, layer } = monitor('vertical', 'reels');
    view.drawSafeAreas();
    expect(layer.hidden).toBe(false);
    video.shape = 'horizontal';
    view.drawSafeAreas();
    // The switch of the horizontal ones is still off.
    expect(layer.hidden).toBe(true);
    view.setSafeAreas(true);
    expect(layer.querySelectorAll('.studio-safe__area')).toHaveLength(2);
    video.shape = 'vertical';
    view.drawSafeAreas();
    expect(layer.querySelectorAll('.studio-safe__area')).toHaveLength(0);
    expect(layer.querySelectorAll('.studio-safe__covered')).toHaveLength(5);
  });
});

describe('the lines of a vertical frame', () => {
  it('are its edges, its middle and the edges of what the platform leaves free', () => {
    expect(snapLines([], frameLines('vertical', coveredAreaOf('tiktok')))).toEqual({
      x: [0, 540, 1080, 45, 1035],
      y: [0, 960, 1920, 220, 1630],
      partOfX: [{ at: 890, top: 790, bottom: 1920 }],
    });
    expect(frameLines('vertical', coveredAreaOf('reels'))).toEqual({
      x: [0, 540, 1080, 60, 1020],
      y: [0, 960, 1920, 230, 1590],
      partOfX: [{ at: 880, top: 830, bottom: 1860 }],
    });
  });

  it('are those of all the platforms while none is shown, as the horizontal ones hold unseen', () => {
    expect(frameLines('vertical', null)).toEqual(frameLines('vertical', COVERED_BY_ANY));
    expect(frameLines('horizontal', null)).toEqual(
      frameLines('horizontal', coveredAreaOf('shorts')),
    );
  });
});

describe('the platform chosen', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      addEventListener: () => {},
      removeEventListener: () => {},
      clearTimeout: () => {},
    });
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
      },
    );
  });

  it('is saved with the layout of the studio', () => {
    const save = vi.fn();
    const screen = document.createElement('div');
    Object.assign(screen.style, { removeProperty: () => {}, setProperty: () => {} });
    const layout = new StudioLayout({
      screen,
      initial: DEFAULT_STUDIO_LAYOUT,
      save,
    });
    layout.setPlatformAreas('tiktok');
    expect(layout.platformAreas).toBe('tiktok');
    expect(save.mock.calls).toEqual([[{ ...DEFAULT_STUDIO_LAYOUT, platformAreas: 'tiktok' }]]);
  });

  it('gives a drag on the monitor its guides, from the next drag on', () => {
    let platforms: PlatformAreas = 'shorts';
    const timeline = newTimeline(undefined, FACTS);
    timeline.shape = 'vertical';
    const host = new FakeElement('div');
    const studioMonitor = new Monitor({
      view: host as never,
      state: newState(project(timeline)),
      targets: () => targetsOf(timeline),
      surface: { alphaAt: () => 1, textLines: () => null },
      playhead: () => T,
      rows: { selection: {} as never, at: () => null },
      coveredArea: () => coveredAreaOf(platforms),
    });
    const frame = studioMonitor.layer.querySelector(
      '[data-studio="monitor"]',
    ) as unknown as FakeElement;
    Object.assign(frame, { setPointerCapture: () => {}, hasPointerCapture: () => false });
    const { left, top } = frame.getBoundingClientRect();
    const fire = (type: string, x: number, y: number): void => {
      const event = {
        type,
        target: frame,
        button: 0,
        buttons: 1,
        pointerId: 1,
        clientX: left + x,
        clientY: top + y,
        preventDefault: () => {},
      };
      for (const listener of frame.listeners.get(type) ?? []) listener(event as never);
    };
    /** Drags an element so that its bottom edge, at y 900, is at `bottom`: the level guides it shows. */
    const guidesOfDrag = (bottom: number): (string | undefined)[] => {
      fire('pointerdown', 250, 850);
      fire('pointermove', 250, bottom - 50);
      const shown = allOf(host, '.studio-guide--y').map(({ style }) => style.top);
      expect(studioMonitor.cancel()).toBe(true);
      return shown;
    };
    expect(guidesOfDrag(1632)).toEqual([]);
    platforms = 'tiktok';
    expect(guidesOfDrag(1632)).toEqual(['1630px']);
    platforms = 'off';
    expect(guidesOfDrag(1592)).toEqual(['1590px']);
    studioMonitor.dispose();
  });
});

describe('the safe areas in the monitor’s header', () => {
  const MARKS: HeaderMarks = {
    looping: false,
    inOut: { in: null, out: null },
    end: 1000,
    plan: null,
    dropped: 0,
    exactProgress: null,
    loudnessWait: null,
    solo: false,
    shape: 'horizontal',
    website: null,
  };

  function header(chosen: PlatformAreas) {
    const kept: PlatformAreas[] = [];
    const made = new MonitorHeader({
      zoom: {
        fitZoom: 0.5,
        zoom: 0.5,
        view: { zoom: null },
        sizes: () => ({ video: { width: 1080, height: 1920 } }),
        subscribe: () => {},
      } as unknown as MonitorZoom,
      toggleSafeAreas: () => true,
      platformAreas: {
        get: () => chosen,
        covered: () => null,
        set: (next) => kept.push(next),
        custom: () => null,
        setCustom: () => {},
      },
      state: newState(project(newTimeline())),
      saveFrame: () => {},
      website: { explain: () => {}, showProject: () => {} },
    });
    const element = made.element as unknown as FakeElement;
    return {
      made,
      kept,
      toggle: () => element.querySelector('[data-studio="safe"]'),
      menu: () => element.querySelector('[data-select="platform-areas"]'),
      moves: () => element.querySelector('[data-studio="move-to-edges"]') !== null,
    };
  }

  it('are a switch for a horizontal video and a list of the platforms for a vertical one', () => {
    const { made, kept, toggle, menu, moves } = header('reels');
    made.update(MARKS);
    expect([toggle() !== null, menu(), moves()]).toEqual([true, null, false]);
    made.update({ ...MARKS, shape: 'vertical' });
    expect([toggle(), moves()]).toEqual([null, true]);
    expect(menu()!.querySelector('.val')!.textContent).toBe('Reels');
    const options = allOf(menu()!, '[role="option"]');
    expect(options.map((option) => option.getAttribute('data-value'))).toEqual([
      'off',
      'shorts',
      'tiktok',
      'reels',
      'all',
      'custom',
    ]);
    options[4]!.click();
    expect(kept).toEqual(['all']);
    made.update(MARKS);
    expect([toggle() !== null, menu(), moves()]).toEqual([true, null, false]);
  });
});
