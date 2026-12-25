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
  website: null,
};
const ICONS = 'studio-monhead--icons';
const BARE = 'studio-monhead--bare';
const SOLO = '[data-badge="solo"]';
const LOOP = '[data-studio="loop-range"]';
const LAYERS = '[data-badge="layers"]';
const SHARP = '[data-studio="zoom-hint"]';
const LOUDNESS = '[data-studio="loudness-wait"]';
const EXACT = '[data-studio="exact-progress"]';
const DROPPED = '[data-studio="dropped"]';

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

/** A header `room.width` wide whose words take 600, 530, 400 and 300 pixels, a loop range 150 or 50 more. */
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
    website: { explain: () => {}, showProject: () => {} },
  });
  const element = header.element as unknown as FakeElement;
  const loop = element.querySelector('[data-studio="loop-range"]')!;
  const has = (name: string): boolean => element.classList.contains(name);
  const short = (selector: string): boolean =>
    element.querySelector(selector)?.hasAttribute('data-short') ?? false;
  // The labels of the header fit their own boxes: only the row runs out of room here.
  for (const label of element.querySelectorAll('.studio-readout')) {
    Object.assign(label, { scrollWidth: 0, clientWidth: 0 });
  }
  Object.defineProperties(element, {
    clientWidth: { get: () => room.width },
    scrollWidth: {
      get: () =>
        (short(SOLO) ? 300 : has(BARE) ? 400 : has(ICONS) ? 530 : 600) +
        (loop.hidden ? 0 : short(LOOP) ? 50 : 150),
    },
  });
  const steps = () => [
    ...[ICONS, BARE].filter(has),
    ...[SOLO, LOOP, LAYERS, SHARP, LOUDNESS, EXACT, DROPPED].filter(short),
  ];
  return { header, steps };
}

it('shows every word while they fit, and gives them back when there is room again', () => {
  const room = { width: 650 };
  const { header, steps } = headerIn(room);
  header.update(MARKS);
  expect(steps()).toEqual([]);
  header.update({ ...MARKS, looping: true });
  expect(steps()).toEqual([ICONS, BARE]);
  const badges = header.element.querySelector('[data-studio="badges"]')!;
  expect(badges.children).toHaveLength(0);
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
  expect(steps()).toEqual([ICONS, BARE, SOLO, LOOP, SHARP, LOUDNESS, EXACT, DROPPED]);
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

it('shortens the badges last, and gives their words back when there is room', () => {
  const room = { width: 650 };
  const { header, steps } = headerIn(room);
  header.update({ ...MARKS, solo: true });
  const badge = header.element.querySelector('[data-badge="solo"]')!;
  Object.assign(badge, { scrollWidth: 90, clientWidth: 90 });
  const seen = [550, 450, 350, 450, 550, 650].map((width) => {
    room.width = width;
    resized();
    return steps();
  });
  expect(seen).toEqual([[ICONS], [ICONS, BARE], [ICONS, BARE, SOLO], [ICONS, BARE], [ICONS], []]);
});

it('keeps all of what a badge says for a reader of the screen when it is short', () => {
  const { header } = headerIn({ width: 350 });
  header.update({ ...MARKS, solo: true });
  const badge = header.element.querySelector('[data-badge="solo"]') as unknown as FakeElement;
  expect(badge.textContent).toBe('SOLO · PREVIEW ONLY');
  expect(badge.querySelector('.studio-monhead__more')!.textContent).toBe(' · PREVIEW ONLY');
  expect(badge.getAttribute('aria-label')).toBe('SOLO · PREVIEW ONLY');
  expect(badge.getAttribute('data-tip')).toContain('in the preview. The export ignores solo');
});

it('shortens one label after another, and says all of a shortened one on hover', () => {
  const room = { width: 400 };
  const { header, steps } = headerIn(room);
  const looping = { ...MARKS, looping: true, dropped: 12 };
  header.update(looping);
  // The range is short and the rest fits: nothing after it is shortened.
  room.width = 450;
  resized();
  expect(steps()).toEqual([ICONS, BARE, LOOP]);
  const loop = header.element.querySelector(LOOP)!;
  expect(loop.textContent).toBe('Loop 0:00.0 – 0:01.0');
  expect(loop.querySelector('.studio-monhead__more')!.textContent).toBe(' 0:00.0 – 0:01.0');
  expect(loop.getAttribute('data-tip')).toBe('Loop 0:00.0 – 0:01.0');
  expect(loop.getAttribute('aria-label')).toBe('Loop 0:00.0 – 0:01.0');
  const dropped = header.element.querySelector(DROPPED)!;
  const whole = dropped.getAttribute('data-tip');
  room.width = 350;
  resized();
  expect(dropped.textContent).toBe('Skipping 12 frames/s');
  expect(dropped.querySelector('.studio-monhead__more')!.textContent).toBe(' frames');
  expect(dropped.getAttribute('data-tip')).toBe(`Skipping 12 frames/s. ${whole}`);
  room.width = 800;
  resized();
  expect(steps()).toEqual([]);
  expect(loop.getAttribute('data-tip')).toBeNull();
  expect(loop.getAttribute('aria-label')).toBeNull();
  expect(dropped.getAttribute('data-tip')).toBe(whole);
});
