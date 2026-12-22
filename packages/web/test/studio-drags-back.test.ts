/** Esc during the drags of the studio that change nothing of the project puts back what they moved. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentMutes, setMuted } from '../src/audio/volume-sync.ts';
import { leaveHalfDone } from '../src/project/half-done.ts';
import { DEFAULT_STUDIO_LAYOUT } from '../src/prefs/studio-layout-prefs.ts';
import { MonitorZoom } from '../src/studio/monitor/monitor-zoom.ts';
import { ListenControl } from '../src/studio/transport/listen-control.ts';
import { StudioLayout } from '../src/studio/workspace/panel-layout.ts';
import { FakeElement, allOf, fireOnDocument, installFakeDom } from './fake-dom.ts';

const onWindow = new Map<string, (event: unknown) => void>();

beforeEach(() => {
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made, { setPointerCapture: () => {} });
    Object.assign(made.style, { setProperty: () => {}, removeProperty: () => {} });
    return made;
  }) as never;
  vi.stubGlobal('window', {
    devicePixelRatio: 1,
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      onWindow.set(type, listener),
  });
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  leaveHalfDone();
  setMuted('listen', false);
  onWindow.clear();
  vi.unstubAllGlobals();
});

const fire = (element: FakeElement, type: string, more: object = {}): void => {
  const event = { type, button: 0, pointerId: 1, target: element, ...more };
  const quiet = { preventDefault: () => {}, stopPropagation: () => {} };
  for (const listener of element.listeners.get(type) ?? [])
    listener({ ...event, ...quiet } as never);
};
const pressEscape = (): boolean => fireOnDocument('keydown', { code: 'Escape' });

describe('Esc during a drag', () => {
  it('of a border of the panels puts it back, and nothing is kept', () => {
    const screen = document.createElement('div') as unknown as FakeElement;
    const save = vi.fn();
    const layout = new StudioLayout({
      screen: screen as unknown as HTMLElement,
      initial: DEFAULT_STUDIO_LAYOUT,
      save,
    });
    const border = layout.borders[0] as unknown as FakeElement;
    fire(border, 'pointerdown');
    fire(border, 'pointermove', { clientX: 60, clientY: 0 });
    expect(layout.current.library).not.toBe(DEFAULT_STUDIO_LAYOUT.library);
    expect(pressEscape()).toBe(true);
    expect(layout.current).toEqual(DEFAULT_STUDIO_LAYOUT);
    fire(border, 'pointermove', { clientX: 70, clientY: 0 });
    fire(border, 'pointerup');
    expect(layout.current).toEqual(DEFAULT_STUDIO_LAYOUT);
    expect(save).not.toHaveBeenCalled();
    expect(pressEscape()).toBe(false);
  });

  it('of the zoomed picture of the monitor puts it back', () => {
    const view = new FakeElement('div');
    const zoom = new MonitorZoom({
      view: view as unknown as HTMLElement,
      stage: {
        getBoundingClientRect: () => ({ width: 1000, height: 600 }),
      } as unknown as HTMLElement,
      holder: () => null,
      videoSize: () => ({ width: 1920, height: 1080 }),
      active: () => true,
      playPause: () => {},
      changed: () => {},
    });
    zoom.zoomTo(4);
    const before = zoom.view;
    const at = { button: 1, clientX: 0, clientY: 0 };
    fire(view, 'pointerdown', at);
    onWindow.get('pointermove')!({ pointerId: 1, clientX: 50, clientY: 20 });
    expect(zoom.view).not.toEqual(before);
    expect(pressEscape()).toBe(true);
    expect(zoom.view).toEqual(before);
    onWindow.get('pointermove')!({ pointerId: 1, clientX: 90, clientY: 20 });
    expect(zoom.view).toEqual(before);
  });

  it('of the listening volume puts back the volume and the mute', () => {
    let volume = 80;
    setMuted('listen', true);
    const control = new ListenControl({
      volume: () => volume,
      setVolume: (percent) => (volume = percent),
      changed: () => {},
    });
    const input = allOf(control.element as unknown as FakeElement, 'input')[0]!;
    fire(input, 'pointerdown');
    Object.assign(input, { value: '30' });
    fire(input, 'input');
    expect([volume, currentMutes().listen]).toEqual([30, false]);
    expect(pressEscape()).toBe(true);
    expect([volume, currentMutes().listen]).toEqual([80, true]);
  });

  it('is not needed for the listening volume let go where it began, or only pressed', () => {
    let volume = 80;
    const set = vi.fn((percent: number) => (volume = percent));
    setMuted('listen', true);
    const control = new ListenControl({ volume: () => volume, setVolume: set, changed: () => {} });
    const input = allOf(control.element as unknown as FakeElement, 'input')[0]!;
    const letGo = (): void => {
      fireOnDocument('pointerup', { pointerId: 1 });
      fire(input, 'change');
    };
    fire(input, 'pointerdown');
    letGo();
    expect(set).not.toHaveBeenCalled();
    fire(input, 'pointerdown');
    for (const value of ['30', '80']) {
      Object.assign(input, { value });
      fire(input, 'input');
    }
    letGo();
    expect([volume, currentMutes().listen]).toEqual([80, true]);
  });
});
