/** The monitor's header gives up its least needed words, one step at a time, when it is too narrow. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MonitorHeader } from '../src/studio/monitor/monitor-header.ts';
import type { HeaderMarks } from '../src/studio/monitor/monitor-header.ts';
import type { MonitorZoom } from '../src/studio/monitor/monitor-zoom.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { newState, project } from './monitor-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';

const MARKS: HeaderMarks = {
  looping: false,
  inOut: { in: null, out: null },
  end: 1000,
  plan: null,
  dropped: 0,
  exactProgress: null,
  loudnessWait: null,
  solo: false,
  shape: 'vertical',
};
const ICONS = 'studio-monhead--icons';
const BARE = 'studio-monhead--bare';

let resized = (): void => {};

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(listener: () => void) {
        resized = listener;
      }
      observe(): void {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

/** A header `room.width` wide whose words take 600, 530 and 400 pixels, a loop range 150 more. */
function headerIn(room: { width: number }) {
  const header = new MonitorHeader({
    zoom: {
      fitZoom: 0.5,
      zoom: 0.5,
      view: { zoom: null },
      sizes: () => ({ video: { width: 1080, height: 1920 } }),
      subscribe: () => {},
    } as unknown as MonitorZoom,
    toggleSafeAreas: () => true,
    platformAreas: {
      get: () => 'shorts',
      covered: () => null,
      set: () => {},
      custom: () => null,
      setCustom: () => {},
    },
    state: newState(project(newTimeline())),
    saveFrame: () => {},
  });
  const element = header.element as unknown as FakeElement;
  const loop = element.querySelector('[data-studio="loop-range"]')!;
  const has = (name: string): boolean => element.classList.contains(name);
  Object.defineProperties(element, {
    clientWidth: { get: () => room.width },
    scrollWidth: {
      get: () => (has(BARE) ? 400 : has(ICONS) ? 530 : 600) + (loop.hidden ? 0 : 150),
    },
  });
  return { header, steps: () => [ICONS, BARE].filter(has) };
}

it('shows every word while they fit, and gives them back when there is room again', () => {
  const room = { width: 650 };
  const { header, steps } = headerIn(room);
  header.update(MARKS);
  expect(steps()).toEqual([]);
  header.update({ ...MARKS, looping: true });
  expect(steps()).toEqual([ICONS, BARE]);
  header.update(MARKS);
  expect(steps()).toEqual([]);
});

it('gives up words before it cuts a badge short', () => {
  const { header, steps } = headerIn({ width: 650 });
  header.update(MARKS);
  const badges = header.element.querySelector('[data-studio="badges"]') as unknown as FakeElement;
  const cutShort = { scrollWidth: 150, clientWidth: 90 };
  const replace = badges.replaceChildren.bind(badges);
  badges.replaceChildren = (...nodes) => {
    replace(...nodes);
    for (const badge of badges.children) Object.assign(badge, cutShort);
  };
  header.update({ ...MARKS, solo: true });
  expect(steps()).toEqual([ICONS, BARE]);
});

it('follows its own width, and gives up no more than it must', () => {
  const room = { width: 650 };
  const { header, steps } = headerIn(room);
  header.update(MARKS);
  room.width = 550;
  resized();
  expect(steps()).toEqual([ICONS]);
  room.width = 650;
  resized();
  expect(steps()).toEqual([]);
});
