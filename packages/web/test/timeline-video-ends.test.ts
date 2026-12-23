/**
 * "Start video here" and "End video here" as the timeline offers them: the toolbar's two buttons
 * (the last to leave a narrow line, and what they say when nothing can be done), the ruler's menu,
 * and what doing them does to the playhead.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipEnd, timelineEnd } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { buildToolbar } from '../src/studio/timeline/toolbar.ts';
import type { ToolbarHandlers } from '../src/studio/timeline/toolbar.ts';
import { rulerMenu, updateVideoEnds, videoEndHere } from '../src/studio/timeline/video-ends.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const toasts: unknown[][] = [];
vi.mock('../src/ui/toast.ts', () => ({ showToast: (...said: unknown[]) => toasts.push(said) }));

const FRAME = 1000 / 60;

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: 9000, out: 20_000 },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const clipOf = (state: StudioState, kind: string) =>
  state.timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === kind)!;
const results = (state: StudioState) =>
  state.timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;

function host(state: StudioState, playhead: number) {
  const seeks: number[] = [];
  return { state, playhead, frameMs: () => FRAME, seek: (ms: number) => seeks.push(ms), seeks };
}

beforeEach(() => {
  toasts.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe('starting and ending the video here', () => {
  it('ends it at the frame of the time in one step, and leaves the playhead and In and Out', () => {
    const state = newState(project());
    const before = JSON.stringify(state.project);
    const at = clipOf(state, 'playfield').start + 5003;
    const on = host(state, at);
    videoEndHere(on, 'end', at);
    expect(state.undoLabel).toBe('End video here');
    expect(results(state).start).toBeCloseTo(Math.round(at / FRAME) * FRAME, 2);
    expect(timelineEnd(state.timeline)).toBeCloseTo(
      clipEnd(results(state), state.timeline.clockRate),
      6,
    );
    expect(state.project.inOut).toEqual({ in: 9000, out: 20_000 });
    expect(on.seeks).toEqual([]);
    expect(toasts).toEqual([]);
    state.undo();
    expect(JSON.stringify(state.project)).toBe(before);
  });

  it('keeps the playhead at its moment when the time before it goes', () => {
    const start = clipOf(newState(project()), 'playfield').start;
    const at = start + 300 * FRAME;
    const seekWith = (playhead: number): number[] => {
      const on = host(newState(project()), playhead);
      videoEndHere(on, 'start', at);
      expect(on.state.undoLabel).toBe('Start video here');
      return on.seeks;
    };
    expect(seekWith(at)).toEqual([start]);
    // From the ruler's menu the playhead is elsewhere: before the play, in what goes, after it.
    expect(seekWith(start - 500)).toEqual([]);
    expect(seekWith(start + 2000)).toEqual([start]);
    expect(seekWith(at + 3000)[0]).toBeCloseTo(start + 3000, 6);
  });

  it('names the locked tracks that run past the new end', () => {
    const state = newState(project());
    state.edit({ op: 'setTrack', track: 'card-music', patch: { locked: true } });
    const at = clipOf(state, 'playfield').start + 1000;
    videoEndHere(host(state, at), 'end', at);
    expect(toasts).toEqual([
      ['A locked track runs past the end of the video: A2 Card music', 'warning'],
    ]);
  });

  it('changes nothing where it cannot be done, and says why', () => {
    const state = newState(project());
    const on = host(state, 0);
    videoEndHere(on, 'start', 0);
    expect([state.undoLabel, state.status, on.seeks]).toEqual([
      null,
      'Move the playhead into the play',
      [],
    ]);
  });
});

describe('the menu of the ruler', () => {
  it('has the two commands, for the time under the pointer', () => {
    const state = newState(project());
    const at = clipOf(state, 'playfield').start + 300 * FRAME;
    const menu = rulerMenu(host(state, 0), at);
    expect(menu.map(({ label, icon, disabled }) => [label, icon, disabled])).toEqual([
      ['Start video here', 'start-here', undefined],
      ['End video here', 'end-here', undefined],
    ]);
    menu[1]!.run({} as MouseEvent);
    expect(results(state).start).toBeCloseTo(at, 2);
  });

  it('says why one is off', () => {
    const state = newState(project());
    const card = results(state).start;
    expect(rulerMenu(host(state, 0), card).map(({ disabled, tip }) => [disabled, tip])).toEqual([
      [true, 'The Results card has already started here'],
      [true, 'The video already ends here'],
    ]);
  });
});

describe('the buttons of the toolbar', () => {
  /** The toolbar with each label and button 40 px wide, on a line of `width()` px. */
  function toolbar(width: () => number) {
    installFakeDom();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
      },
    );
    const done: string[] = [];
    const handlers = new Proxy({} as ToolbarHandlers, {
      get: (_, name) => (which?: unknown) => done.push([name, which].filter(Boolean).join(' ')),
    });
    const button = () => document.createElement('button');
    const made = buildToolbar(handlers, {
      undo: button(),
      redo: button(),
      preview: button(),
      length: document.createElement('span'),
      status: document.createElement('div'),
    });
    document.body.append(made.element);
    const nodes = () =>
      ([...made.element.childNodes] as unknown as FakeElement[]).filter(
        (node) => node.tagName === 'BUTTON' && !node.hidden,
      );
    Object.defineProperties(made.element, {
      clientWidth: { get: width },
      scrollWidth: {
        get: () => nodes().length * (made.element.classList.contains('tl-tools--icons') ? 20 : 60),
      },
    });
    return { ...made, done };
  }

  it('are after Split, and leave a narrowing line last', () => {
    let width = 0;
    const { element, buttons, fit } = toolbar(() => width);
    const names = [...buttons.keys()];
    expect(names.slice(names.indexOf('split') + 1, names.indexOf('snap'))).toEqual([
      'start-here',
      'end-here',
    ]);
    const all = [...element.childNodes].filter((node) => (node as Element).tagName === 'BUTTON');
    const gone: string[] = [];
    for (width = all.length * 60; width >= 200; width -= 20) {
      fit();
      for (const [name, button] of buttons) {
        if (button.hidden && !gone.includes(name)) gone.push(name);
      }
    }
    expect(gone).toEqual(['ungroup', 'group', 'link', 'loop', 'start-here', 'end-here']);
  });

  it('say why they are off, and do nothing then', () => {
    const { buttons, done } = toolbar(() => 2000);
    const state = newState(project());
    const [start, end] = [buttons.get('start-here')!, buttons.get('end-here')!];
    const play = clipOf(state, 'playfield').start;
    updateVideoEnds(buttons, state, play, FRAME);
    expect([start.dataset.tip, end.dataset.tip]).toEqual(
      Array(2).fill('Move the playhead into the play'),
    );
    expect(start.getAttribute('aria-disabled')).toBe('true');
    start.click();
    end.click();
    expect(done).toEqual([]);
    updateVideoEnds(buttons, state, play + 5000, FRAME);
    expect(start.dataset.tip).toBe('Start the video at the playhead');
    expect(end.dataset.tip).toBe('End the video at the playhead (moves the Results card here)');
    expect(end.getAttribute('aria-disabled')).toBeNull();
    start.click();
    end.click();
    expect(done).toEqual(['videoEnd start', 'videoEnd end']);
  });
});
