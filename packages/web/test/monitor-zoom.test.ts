/** The monitor's zoom controller: what it tells the menu, and the keys it takes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitorZoom } from '../src/studio/monitor/monitor-zoom.ts';

/** A stage of `width` × 600 that can change size, a 1920 × 1080 video, and no holder. */
function setUp() {
  const stage = { width: 1000 };
  const changed = vi.fn();
  const listeners = new Map<string, () => void>();
  const element = {
    addEventListener: (type: string, listener: () => void) => {
      listeners.set(type, listener);
    },
    classList: { add: () => {}, remove: () => {} },
  };
  const zoom = new MonitorZoom({
    view: element as unknown as HTMLElement,
    stage: {
      getBoundingClientRect: () => ({ width: stage.width, height: 600 }),
    } as unknown as HTMLElement,
    holder: () => null,
    videoSize: () => ({ width: 1920, height: 1080 }),
    active: () => true,
    playPause: () => {},
    changed,
  });
  const told = vi.fn();
  zoom.subscribe(told);
  return { zoom, stage, told, changed, listeners };
}

beforeEach(() => {
  vi.stubGlobal('window', { addEventListener: () => {}, devicePixelRatio: 1 });
});
afterEach(() => vi.unstubAllGlobals());

describe('what the zoom tells its listeners', () => {
  it('says so once when the area changes size, not on every refresh of the same size', () => {
    const { zoom, stage, told } = setUp();
    zoom.refresh();
    expect(told).toHaveBeenCalledTimes(1);
    for (let frame = 0; frame < 30; frame += 1) zoom.refresh();
    expect(told).toHaveBeenCalledTimes(1);
    stage.width = 1200;
    zoom.refresh();
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('says so when the zoom changes, and the picture is placed again', () => {
    const { zoom, told, changed } = setUp();
    zoom.refresh();
    told.mockClear();
    zoom.zoomTo(2);
    expect(told).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(zoom.zoom).toBe(2);
    zoom.fit();
    expect(zoom.view.zoom).toBeNull();
  });
});

describe('the keys the zoom takes', () => {
  const press = (modifiers: Partial<KeyboardEvent> = {}) =>
    ({
      code: 'Space',
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      ...modifiers,
    }) as KeyboardEvent;

  it('holds Space to pan a zoomed monitor, but not with Ctrl, Alt or Meta held', () => {
    const { zoom, listeners } = setUp();
    zoom.refresh();
    zoom.zoomTo(4);
    listeners.get('pointerenter')?.();
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey'] as const) {
      expect(zoom.key(press({ [modifier]: true })), modifier).toBe(false);
    }
    expect(zoom.key(press())).toBe(true);
  });
});
