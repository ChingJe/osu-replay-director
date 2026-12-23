/** The keys and the button of "Save frame", and the menu of the project's pictures. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayContext } from '../src/play/playback-types.ts';
import { listenToWindow } from '../src/play/playback-events.ts';
import { MonitorHeader } from '../src/studio/monitor/monitor-header.ts';
import type { MonitorZoom } from '../src/studio/monitor/monitor-zoom.ts';
import { attachDropdown } from '../src/ui/dropdown.ts';
import { el } from '../src/dom.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState, project } from './monitor-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

const zoom = {
  fitZoom: 0.5,
  zoom: 0.5,
  view: { zoom: null },
  sizes: () => ({ video: { width: 1920, height: 1080 } }),
  subscribe: () => {},
} as unknown as MonitorZoom;

describe('the Save frame button', () => {
  it('stands before Safe areas, and waits for the preview and while a frame is saved', () => {
    let saves = 0;
    const header = new MonitorHeader({
      zoom,
      toggleSafeAreas: () => true,
      platformAreas: {
        get: () => 'off',
        covered: () => null,
        set: () => {},
        custom: () => null,
        setCustom: () => {},
      },
      state: newState(project(newTimeline())),
      saveFrame: () => saves++,
      website: { explain: () => {}, showProject: () => {} },
    });
    const element = header.element as unknown as FakeElement;
    const buttons = allOf(element, 'button').map((button) => button.textContent);
    expect(buttons.slice(-2)).toEqual(['Save frame', 'Safe areas']);
    const button = element.querySelector('[data-studio="save-frame"]')!;
    expect(button.getAttribute('data-tip')).toBe('Save frame: this frame as a picture, into Media');
    expect(button.getAttribute('data-tip-shortcut')).toBe('studio.saveFrame');
    expect(button.disabled).toBe(true);
    header.setFrameReady(true);
    expect(button.disabled).toBe(false);
    button.click();
    expect(saves).toBe(1);
    header.setSavingFrame(true);
    header.setFrameReady(true);
    expect(button.disabled).toBe(true);
    expect(button.querySelector('.spinner')).not.toBeNull();
    header.setSavingFrame(false);
    expect(button.disabled).toBe(false);
    expect(button.querySelector('.spinner')).toBeNull();
  });
});

describe('the player’s Ctrl+E', () => {
  it('exports, but not with Shift, which saves the frame', () => {
    const listeners: ((event: unknown) => void)[] = [];
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: (event: unknown) => void, options: object) => {
        if (type === 'keydown' && !('passive' in options)) listeners.push(listener);
      },
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
      },
    );
    const run = vi.fn();
    const exportVideo = vi.fn(async () => {});
    listenToWindow(
      {
        signal: new AbortController().signal,
        controller: { run },
        fullScreen: { subscribe: () => () => {} },
        chrome: { stage: {} },
      } as unknown as PlayContext,
      exportVideo,
    );
    const press = (shiftKey: boolean): void =>
      listeners[0]!({
        code: 'KeyE',
        key: 'e',
        ctrlKey: true,
        shiftKey,
        altKey: false,
        metaKey: false,
        repeat: false,
        target: null,
        preventDefault: () => {},
      });
    press(true);
    expect(exportVideo).not.toHaveBeenCalled();
    press(false);
    expect(exportVideo).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('a menu with pictures', () => {
  it('has a heading over the item it is given with, and pictures before the names', () => {
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal('getComputedStyle', () => ({}));
    vi.stubGlobal('window', {
      innerHeight: 800,
      innerWidth: 1200,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const button = el('button');
    const ran: string[] = [];
    attachDropdown(button, [
      {
        name: 'a',
        label: 'a.png',
        icon: null,
        heading: 'Pictures',
        picture: el('img'),
        separated: true,
        run: () => ran.push('a'),
      },
      { name: 'disk', label: 'File on disk…', icon: 'folder-open', run: () => ran.push('disk') },
    ]);
    document.body.append(button);
    button.click();
    const menu = FakeElement.body.querySelector('.menu')!;
    expect(menu.classList.contains('menu--pictures')).toBe(true);
    expect(menu.children.map((child) => child.textContent)).toEqual([
      'Pictures',
      'a.png',
      '',
      'File on disk…',
    ]);
    expect(menu.querySelector('.menu__picture')!.children[0]!.tagName).toBe('IMG');
    menu.querySelector('[data-item="a"]')!.click();
    expect(ran).toEqual(['a']);
  });
});
