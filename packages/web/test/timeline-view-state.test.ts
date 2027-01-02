/** Taking and putting back the timeline's view: what no longer exists is dropped, not restored. */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { captureTimelineView, restoreTimelineView } from '../src/studio/timeline/timeline-view.ts';
import type { TimelineViewHost, TimelineViewState } from '../src/studio/timeline/timeline-view.ts';

const clip = (id: string, start: number) => ({ id, start });
const timeline = {
  video: [{ id: 'v1', clips: [clip('a', 0), clip('b', 20_000)] }],
  audio: [{ id: 'a1', clips: [] }],
};

function host(selected: string[], overrides: Partial<TimelineViewHost> = {}) {
  const calls: string[] = [];
  const scroller = { scrollLeft: 0, scrollTop: 0 } as HTMLElement;
  const state = { zoom: 0.1, panel: 'timeline' as 'timeline' | 'mixer', razor: false };
  const made: TimelineViewHost = {
    state: { timeline, selected: { clips: selected } } as unknown as TimelineViewHost['state'],
    scroller,
    grid: { querySelector: () => null } as unknown as HTMLElement,
    zoom: () => state.zoom,
    setZoom: (value) => {
      state.zoom = value;
    },
    playhead: {
      line: { hidden: true } as HTMLElement,
      time: 5000,
      place: () => calls.push('place'),
    },
    keys: { open: new Set<string>(), selection: null },
    audio: { selection: null },
    solo: new Set<string>(),
    tool: {
      get razorOn() {
        return state.razor;
      },
      setRazor: (on) => {
        state.razor = on;
      },
    },
    panel: {
      get view() {
        return state.panel;
      },
      set: (view) => {
        state.panel = view;
      },
    },
    width: () => 1000,
    zoomLimits: () => ({ min: 0.01, max: 0.5 }),
    update: () => calls.push('update'),
    render: () => calls.push('render'),
    refreshRuler: () => calls.push('ruler'),
    soloChanged: () => calls.push('solo'),
    ...overrides,
  };
  return { made, calls, state };
}

const view = (change: Partial<TimelineViewState>): TimelineViewState => ({
  zoom: 0.2,
  scrollLeft: 300,
  scrollTop: 40,
  panel: 'mixer',
  openKeys: [],
  keys: null,
  point: null,
  solo: [],
  razor: false,
  keep: null,
  ...change,
});

describe('the timeline view put back', () => {
  // The unit tests run without a page: the one function of it that the view reads.
  beforeAll(() => {
    vi.stubGlobal('CSS', { escape: (text: string) => text });
  });

  it('keeps the zoom within what the video allows now', () => {
    const { made, state } = host([]);
    expect(restoreTimelineView(made, view({ zoom: 5 }))).toBe(true);
    expect(state.zoom).toBe(0.5);
    expect(made.scroller.scrollLeft).toBe(300);
    expect(made.scroller.scrollTop).toBe(40);
    expect(state.panel).toBe('mixer');
  });

  it('keeps the razor as the tool', () => {
    const { made } = host([]);
    made.tool.setRazor(true);
    const kept = captureTimelineView(made);
    made.tool.setRazor(false);
    restoreTimelineView(made, kept);
    expect(made.tool.razorOn).toBe(true);
  });

  it('drops solo and open keyframe rows of tracks that are gone', () => {
    const { made, calls } = host([]);
    restoreTimelineView(made, view({ solo: ['a1', 'gone'], openKeys: ['v1', 'gone'] }));
    expect([...made.solo]).toEqual(['a1']);
    expect([...made.keys.open]).toEqual(['v1']);
    expect(calls).toContain('solo');
  });

  it('does nothing and says so while the lanes have no width', () => {
    const { made, state } = host([], { update: () => undefined });
    state.zoom = 0;
    expect(restoreTimelineView(made, view({}))).toBe(false);
    expect(made.scroller.scrollLeft).toBe(0);
  });

  it('brings the clip kept into view when the scroll no longer shows it', () => {
    const { made } = host([]);
    restoreTimelineView(made, view({ zoom: 0.1, scrollLeft: 0, keep: { clip: 'b' } }));
    expect(made.scroller.scrollLeft).toBeGreaterThan(0);
  });

  it('leaves the restored scroll when the clip kept is gone', () => {
    const { made } = host([]);
    restoreTimelineView(made, view({ zoom: 0.1, scrollLeft: 7, keep: { clip: 'gone' } }));
    expect(made.scroller.scrollLeft).toBe(7);
  });

  it('takes the clip selected last as what to keep, only when it is shown', () => {
    const shown = host(['a', 'b'], {
      grid: {
        querySelector: () => ({ getBoundingClientRect: () => ({ left: 600 }) }),
      } as unknown as HTMLElement,
      scroller: {
        scrollLeft: 0,
        scrollTop: 0,
        getBoundingClientRect: () => ({ left: 0, right: 1000 }),
      } as unknown as HTMLElement,
    });
    expect(captureTimelineView(shown.made).keep).toEqual({ clip: 'b' });
    expect(captureTimelineView(host(['b']).made).keep).toBeNull();
  });
});
