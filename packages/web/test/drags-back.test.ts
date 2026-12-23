/** Esc puts back what a drag moved that writes nothing into the project: volumes, the player's time, a filter. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  currentMutes,
  currentVolume,
  noteVolume,
  setMuted,
  setVolumeHost,
} from '../src/audio/volume-sync.ts';
import { DEFAULT_VOLUME } from '../src/audio/volume.ts';
import type { VolumeSettings } from '../src/audio/volume.ts';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import type { LibraryFilter } from '../src/library/filter.ts';
import { PlayerPanel } from '../src/play/player-panel.ts';
import { VolumeControl } from '../src/play/volume-control.ts';
import { dropHalfDone, leaveHalfDone } from '../src/project/half-done.ts';
import { FilterPanel } from '../src/shell/screen/filter-panel.ts';
import { withRange } from '../src/shell/screen/library-state.ts';
import { createAutoModsPicker } from '../src/ui/auto-mods-picker.ts';
import { mountVolumeOverlay } from '../src/ui/volume-overlay.ts';
import { FakeElement, allOf, fireOnDocument, installFakeDom } from './fake-dom.ts';
import { installFakeRanges } from './fake-range.ts';
import type { FakeRange } from './fake-range.ts';

let onWindow: { type: string; signal: AbortSignal | undefined; listener(): void }[] = [];
const fireOnWindow = (type: string): void => {
  for (const { type: of, signal, listener } of [...onWindow])
    if (of === type && signal?.aborted !== true) listener();
};

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  installFakeRanges();
  document.createElementNS = ((_: string, tag: string) => document.createElement(tag)) as never;
  vi.stubGlobal('window', {
    innerHeight: 900,
    innerWidth: 1600,
    devicePixelRatio: 1,
    clearTimeout,
    addEventListener: (type: string, listener: () => void, options?: { signal?: AbortSignal }) =>
      onWindow.push({ type, listener, signal: options?.signal }),
  });
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('getComputedStyle', () => ({ color: '' }));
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
  setVolumeHost(null);
  setMuted('master', false);
  onWindow = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pressEscape = (repeat = false): boolean =>
  fireOnDocument('keydown', { code: 'Escape', key: 'Escape', repeat });
const fake = (element: unknown): FakeElement => element as FakeElement;
const rangeIn = (root: unknown, selector: string): FakeRange =>
  allOf(fake(root), selector)[0] as FakeRange;
const letGo = (input: FakeRange): void => {
  input.letGo();
  vi.runAllTimers();
};

function keepVolumes(start: VolumeSettings): void {
  let volume = start;
  setVolumeHost({ volume: () => volume, apply: (next) => (volume = next) });
}

describe('a meter of the volume display dragged', () => {
  function drag() {
    const parent = document.createElement('div');
    const unmount = mountVolumeOverlay(parent);
    const root = fake(parent).children[0]!;
    const ring = allOf(root, '[data-meter="master"]')[0]!;
    const fire = (type: string, clientY: number): void =>
      void ring.dispatch(type, { button: 0, pointerId: 1, clientY });
    return { fire, unmount };
  }

  it('gives back the volume and the mute at Esc, and the release changes nothing', () => {
    keepVolumes({ ...DEFAULT_VOLUME, master: 40 });
    setMuted('master', true);
    const { fire, unmount } = drag();
    fire('pointerdown', 500);
    fire('pointermove', 460);
    expect([currentVolume().master, currentMutes().master]).toEqual([60, false]);
    expect(pressEscape()).toBe(true);
    expect([currentVolume().master, currentMutes().master]).toEqual([40, true]);
    fire('pointermove', 400);
    fire('pointerup', 400);
    expect([currentVolume().master, currentMutes().master]).toEqual([40, true]);
    expect(pressEscape()).toBe(false);
    unmount();
  });

  it('keeps the volume it is let go at, and what it has when it is interrupted', () => {
    keepVolumes({ ...DEFAULT_VOLUME, master: 40 });
    const { fire, unmount } = drag();
    for (const [end, volume] of [
      ['pointerup', 60],
      ['pointercancel', 80],
    ] as const) {
      fire('pointerdown', 500);
      fire('pointermove', 460);
      fire(end, 460);
      expect(pressEscape()).toBe(false);
      expect(currentVolume().master).toBe(volume);
    }
    unmount();
  });

  it('does not keep the display’s hold on Esc once it is gone', () => {
    keepVolumes({ ...DEFAULT_VOLUME, master: 40 });
    const { fire, unmount } = drag();
    fire('pointerdown', 500);
    unmount();
    expect(pressEscape()).toBe(false);
  });
});

describe('a slider of the player’s volume dragged', () => {
  it('gives back the volume and the mute at Esc', () => {
    keepVolumes({ ...DEFAULT_VOLUME, master: 40 });
    setMuted('master', true);
    const control = new VolumeControl({
      volume: currentVolume(),
      onChange: (next) => {
        const before = currentVolume();
        setVolumeHost({ volume: () => next, apply: () => {} });
        noteVolume(before, next);
      },
    });
    const input = rangeIn(control.element, '[data-volume="master"]');
    input.press();
    input.to(70);
    expect([currentVolume().master, currentMutes().master]).toEqual([70, false]);
    expect(pressEscape()).toBe(true);
    expect([currentVolume().master, currentMutes().master, input.value]).toEqual([40, true, '40']);
    input.to(90);
    letGo(input);
    expect([currentVolume().master, currentMutes().master, input.value]).toEqual([40, true, '40']);
  });
});

describe('the player’s time line dragged', () => {
  function player() {
    const calls: string[] = [];
    const panel = new PlayerPanel({
      range: { start: 0, end: 1000 },
      density: [],
      breaks: [],
      markers: { markers: [], failTime: null } as never,
      speed: 1,
      volume: DEFAULT_VOLUME,
      hudHidden: false,
      handlers: {
        scrubStart: () => calls.push('start'),
        scrub: (time: number) => calls.push(`scrub ${time}`),
        scrubEnd: () => calls.push('end'),
        scrubTakeBack: () => calls.push('take back'),
      } as never,
    });
    const fire = (type: string, clientX: number, buttons = 1): void =>
      void fake(panel.track).dispatch(type, { button: 0, pointerId: 1, clientX, buttons });
    return { calls, fire, panel };
  }

  it('is taken back at Esc, and does nothing until it is pressed again', () => {
    const { calls, fire } = player();
    fire('pointerdown', 20);
    fire('pointermove', 60);
    expect(pressEscape()).toBe(true);
    expect(calls).toEqual(['start', 'scrub 100', 'scrub 500', 'take back']);
    fire('pointermove', 70);
    fire('pointerup', 70);
    expect(calls).toHaveLength(4);
    expect(pressEscape()).toBe(false);
  });

  it('keeps Esc held down from doing more until it is let go or pressed again', () => {
    const { fire } = player();
    const takeBack = (): void => {
      fire('pointerdown', 20);
      expect(pressEscape()).toBe(true);
      expect(pressEscape(true)).toBe(true);
      expect(pressEscape(true)).toBe(true);
    };
    takeBack();
    fireOnDocument('keyup', { code: 'KeyA' });
    expect(pressEscape(true)).toBe(true);
    fireOnDocument('keyup', { code: 'Escape' });
    expect(pressEscape(true)).toBe(false);
    takeBack();
    fireOnWindow('blur');
    expect(pressEscape(true)).toBe(false);
    takeBack();
    expect(pressEscape()).toBe(false);
    expect(pressEscape(true)).toBe(false);
  });

  it('lets go of Esc when the player is taken down under it', () => {
    const { calls, fire, panel } = player();
    fire('pointerdown', 20);
    panel.destroy();
    expect(pressEscape()).toBe(false);
    expect(calls).toEqual(['start', 'scrub 100']);
  });

  it.each(['pointerup', 'pointercancel', 'blur', 'another project', 'a missed release'])(
    'stays where it is at %s, and Esc is not the time line’s after it',
    (end) => {
      const { calls, fire } = player();
      fire('pointerdown', 20);
      if (end === 'blur') fireOnWindow('blur');
      else if (end === 'another project') dropHalfDone();
      else if (end === 'a missed release') fire('pointermove', 60, 0);
      else fire(end, 20);
      expect(calls).toEqual(['start', 'scrub 100', 'end']);
      expect(pressEscape()).toBe(false);
    },
  );
});

describe('a thumb of a filter’s range dragged', () => {
  function stars(filter: LibraryFilter) {
    const seen: LibraryFilter[] = [];
    const panel = new FilterPanel({
      button: document.createElement('button'),
      onChange: (next) => {
        seen.push(next);
        panel.update(next, 'beatmaps', null as never);
      },
      onReset: () => {},
      onToggle: () => {},
    });
    panel.update(filter, 'beatmaps', null as never);
    panel.open();
    const input = rangeIn(panel.element, '[data-range="stars"] .lo');
    return { input, seen, panel };
  }

  it('gives back the range it had at Esc, also one between the slider’s steps', () => {
    const range = { min: { value: 2.345, inclusive: false }, max: null };
    const { input, seen, panel } = stars(withRange(EMPTY_FILTER, 'stars', range));
    const before = input.value;
    input.press();
    input.to(6);
    expect(seen.at(-1)!.ranges.stars.min?.value).toBe(6);
    expect(pressEscape()).toBe(true);
    expect(seen.at(-1)!.ranges.stars).toEqual(range);
    expect(input.value).toBe(before);
    input.to(8);
    letGo(input);
    expect(seen.at(-1)!.ranges.stars).toEqual(range);
    expect(panel.isOpen).toBe(true);
  });

  it('keeps the range it is let go at', () => {
    const { input, seen } = stars(EMPTY_FILTER);
    input.press();
    input.to(6);
    letGo(input);
    expect(seen.at(-1)!.ranges.stars.min?.value).toBe(6);
  });
});

describe('the speed of Auto’s mods dragged', () => {
  it('gives back the speed at Esc and chooses nothing', () => {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    const picker = createAutoModsPicker({
      mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
      beatmap: null,
      base: { cs: 4, ar: 9, od: 8, hp: 5, bpm: 180, lengthMs: 60_000, stars: null },
      onChange,
      onPreview,
    } as never);
    const input = rangeIn(picker.element, '[data-field="auto-speed"]');
    input.press();
    input.to(1.8);
    expect(pressEscape()).toBe(true);
    expect(input.value).toBe('1.3');
    expect(onPreview.mock.lastCall![0]).toEqual([
      { acronym: 'DT', settings: { speed_change: 1.3 } },
    ]);
    input.to(1.9);
    letGo(input);
    expect(onChange).not.toHaveBeenCalled();
    input.press();
    input.to(1.6);
    letGo(input);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
