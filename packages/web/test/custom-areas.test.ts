/** The covered areas a person sets: four numbers in the list of the platforms, kept with the studio's layout. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { elementClipsOf, playfieldClipsOf } from '@ord/core/edit';
import type { CoveredSides } from '@ord/core/edit';
import { coveredAreaOf } from '../src/geometry/platform-areas.ts';
import { DEFAULT_STUDIO_LAYOUT, parseStudioLayout } from '../src/prefs/studio-layout-prefs.ts';
import type { StudioLayoutPrefs } from '../src/prefs/studio-layout-prefs.ts';
import { MonitorHeader } from '../src/studio/monitor/monitor-header.ts';
import type { MonitorZoom } from '../src/studio/monitor/monitor-zoom.ts';
import { MonitorView } from '../src/studio/monitor/monitor-view.ts';
import { platformAreasHost } from '../src/studio/monitor/platform-areas-host.ts';
import { StudioLayout } from '../src/studio/workspace/panel-layout.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState, project } from './monitor-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
    },
  );
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
});
afterEach(() => vi.unstubAllGlobals());

const MINE: CoveredSides = { top: 100, bottom: 200, left: 30, right: 40 };

function layoutOf(more: Partial<StudioLayoutPrefs> = {}) {
  const screen = document.createElement('div');
  Object.assign(screen.style, { removeProperty: () => {}, setProperty: () => {} });
  const save = vi.fn();
  const initial = { ...DEFAULT_STUDIO_LAYOUT, ...more };
  return { save, layout: new StudioLayout({ screen, initial, save }) };
}

function opened(more: Partial<StudioLayoutPrefs> = {}) {
  const { layout } = layoutOf(more);
  // One element alone, its top at 300, over the play.
  const timeline = newTimeline();
  timeline.shape = 'vertical';
  playfieldClipsOf(timeline)[0]!.transform.rect = { x: 80, y: 446, width: 920, height: 690 };
  const song = elementClipsOf(timeline).find(({ type }) => type !== 'skip');
  song!.transform.rect = { x: 100, y: 300, width: 200, height: 40 };
  timeline.video = timeline.video.filter(({ clips }) =>
    clips.every((clip) => clip.kind !== 'element' || clip === song),
  );
  const picture = new FakeElement('div');
  const view = new MonitorView(picture as never, {
    shape: () => 'vertical',
    coveredArea: () => layout.coveredArea,
  });
  const header = new MonitorHeader({
    zoom: {
      fitZoom: 0.5,
      zoom: 0.5,
      view: { zoom: null },
      sizes: () => ({ video: { width: 1080, height: 1920 } }),
      subscribe: () => {},
    } as unknown as MonitorZoom,
    toggleSafeAreas: () => true,
    platformAreas: platformAreasHost(layout, () => view.drawSafeAreas()),
    state: newState(project(timeline)),
    saveFrame: () => {},
    website: { explain: () => {}, showProject: () => {} },
  });
  header.update({
    looping: false,
    inOut: { in: null, out: null },
    end: 1000,
    plan: null,
    dropped: 0,
    exactProgress: null,
    loudnessWait: null,
    solo: false,
    shape: 'vertical',
    website: null,
  });
  const menu = (header.element as unknown as FakeElement).querySelector(
    '[data-select="platform-areas"]',
  )!;
  const list = allOf(menu, '[role="listbox"]')[0]!;
  const field = (side: string) =>
    menu.querySelector(`[data-covered="${side}"]`)! as FakeElement & { value: string };
  menu.querySelector('.select__btn')!.click();
  return {
    layout,
    /** The height of the first shape drawn over the picture; null: none is. */
    shaded: () =>
      picture.querySelector('[data-studio="safe-areas"]')!.children[0]?.style.height ?? null,
    moveTip: () =>
      (header.element as unknown as FakeElement).querySelector('[data-studio="move-to-edges"]')!
        .dataset.tip,
    list,
    field,
    expanded: () => menu.querySelector('.select__btn')!.getAttribute('aria-expanded'),
    isOpen: () => list.classList.contains('is-open'),
    choose: (value: string) => menu.querySelector(`[data-value="${value}"]`)!.click(),
    fieldsShown: () => !field('top').closest('.studio-covered-fields')!.parentElement!.hidden,
    values: () => ['top', 'bottom', 'left', 'right'].map((side) => field(side).value),
    type: (side: string, value: string) => {
      field(side).value = value;
      field(side).dispatch('change');
    },
    /** Whether the page took the key from the field that has the focus. */
    press: (key: string, shiftKey = false) => list.dispatch('keydown', { key, shiftKey }),
  };
}

describe('choosing Custom', () => {
  it.each([
    ['off', { top: 230, bottom: 330, left: 60, right: 200 }],
    ['shorts', { top: 185, bottom: 310, left: 55, right: 180 }],
    ['tiktok', { top: 220, bottom: 290, left: 45, right: 190 }],
    ['reels', { top: 230, bottom: 330, left: 60, right: 200 }],
    ['all', { top: 230, bottom: 330, left: 60, right: 200 }],
  ] as const)('starts from %s the first time', (before, sides) => {
    const { layout, save } = layoutOf({ platformAreas: before });
    layout.setPlatformAreas('custom');
    expect(layout.customAreas).toEqual(sides);
    expect(layout.coveredArea).toEqual(sides);
    expect(save).toHaveBeenCalledWith({
      ...DEFAULT_STUDIO_LAYOUT,
      platformAreas: 'custom',
      customAreas: sides,
    });
  });

  it('has its own numbers again after another platform', () => {
    const { layout } = layoutOf({ platformAreas: 'custom', customAreas: MINE });
    layout.setPlatformAreas('reels');
    expect(layout.coveredArea).toEqual(coveredAreaOf('reels'));
    layout.setPlatformAreas('custom');
    expect(layout.coveredArea).toEqual(MINE);
  });

  it('leaves the list open, with the four numbers under the options', () => {
    const menu = opened({ platformAreas: 'shorts' });
    expect(menu.fieldsShown()).toBe(false);
    menu.choose('custom');
    expect([menu.isOpen(), menu.fieldsShown()]).toEqual([true, true]);
    expect(menu.expanded()).toBe('true');
    expect(menu.values()).toEqual(['185', '310', '55', '180']);
    menu.choose('shorts');
    expect([menu.isOpen(), menu.fieldsShown()]).toEqual([false, false]);
  });
});

describe('the four numbers', () => {
  const custom = { platformAreas: 'custom', customAreas: MINE } as const;

  it('are taken as whole ones within their limits', () => {
    const menu = opened(custom);
    menu.type('top', '801');
    menu.type('bottom', '-5');
    menu.type('left', '12.6');
    menu.type('right', '9999');
    expect(menu.layout.coveredArea).toEqual({ top: 800, bottom: 0, left: 13, right: 400 });
    expect(menu.values()).toEqual(['800', '0', '13', '400']);
  });

  it('go back to what they were when a field is left empty', () => {
    const menu = opened(custom);
    menu.type('top', '');
    expect(menu.values()[0]).toBe('100');
    expect(menu.layout.coveredArea).toEqual(MINE);
  });

  it('keep the keys typed in them, and Tab goes through them before it closes the list', () => {
    const menu = opened(custom);
    menu.field('top').focus();
    expect(['ArrowUp', 'ArrowDown', 'Home', 'End', '1'].map((key) => menu.press(key))).toEqual(
      Array(5).fill(false),
    );
    expect(FakeElement.focused).toBe(menu.field('top'));
    menu.press('Tab');
    expect(menu.isOpen()).toBe(true);
    menu.field('right').focus();
    menu.press('Tab', true);
    expect(menu.isOpen()).toBe(true);
    menu.press('Tab');
    expect(menu.isOpen()).toBe(false);
  });

  it('close with Escape', () => {
    const menu = opened(custom);
    menu.field('left').focus();
    expect(menu.press('Escape')).toBe(true);
    expect(menu.isOpen()).toBe(false);
  });
});

describe('what follows the choice', () => {
  const NO_PLATFORM = 'Choose a platform in Safe areas first';

  it('is the shading and Move to edges, when another platform is chosen', () => {
    const menu = opened();
    expect([menu.shaded(), menu.moveTip()]).toEqual([null, NO_PLATFORM]);
    menu.choose('shorts');
    expect(menu.shaded()).toBe(`${(185 / 1920) * 100}%`);
    expect(menu.moveTip()).not.toBe(NO_PLATFORM);
    menu.choose('off');
    expect([menu.shaded(), menu.moveTip()]).toEqual([null, NO_PLATFORM]);
  });

  it('is both when a number of Custom changes', () => {
    const menu = opened({ platformAreas: 'custom', customAreas: { ...MINE, top: 300 } });
    expect(menu.moveTip()).toBe('Already at the edges');
    menu.type('top', '240');
    expect(menu.shaded()).toBe('12.5%');
    expect(menu.moveTip()).toContain('Moves what is above the gameplay');
  });
});

describe('the numbers stored', () => {
  const read = (customAreas: unknown, platformAreas = 'custom') => {
    const { platformAreas: platforms, customAreas: sides } = parseStudioLayout({
      platformAreas,
      customAreas,
    });
    return [platforms, sides];
  };

  it('are read back, whatever is chosen', () => {
    expect(read(MINE)).toEqual(['custom', MINE]);
    expect(read(MINE, 'reels')).toEqual(['reels', MINE]);
  });

  it.each([
    ['nothing', undefined],
    ['a list', [1, 2, 3, 4]],
    ['one missing', { top: 1, bottom: 2, left: 3 }],
    ['one too large', { ...MINE, left: 401 }],
    ['one below nothing', { ...MINE, top: -1 }],
    ['one that is not whole', { ...MINE, top: 1.5 }],
    ['one that is no number', { ...MINE, top: '100' }],
  ])('are as if never kept with %s', (_, stored) => {
    expect(read(stored)).toEqual(['off', null]);
    expect(read(stored, 'tiktok')).toEqual(['tiktok', null]);
  });
});
