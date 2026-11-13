/**
 * Two parts the studio and its time line hand their key and pointer work to: the arrow keys that
 * move the selected clips on the monitor, and the typing of a track's name in its header.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '@ord/core';
import { MonitorNudge } from '../src/studio/monitor/monitor-nudge.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';
import type { StudioProject } from '../src/project/project.ts';
import { Renaming } from '../src/studio/timeline/renaming.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function setUp() {
  const layout = defaultLayout();
  const project = {
    layout,
    timeline: newTimeline(layout, FACTS),
    inOut: { in: null, out: null },
  } as StudioProject;
  return newState(project, FACTS);
}

afterEach(() => vi.unstubAllGlobals());

describe('the arrow keys on the monitor', () => {
  it('start a run of moves only for selected clips that are on the picture, and end it', () => {
    vi.stubGlobal('window', globalThis);
    const state = setUp();
    const id = state.timeline.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'playfield')!.id;
    let on: PickTarget[] = [];
    const nudge = new MonitorNudge({ state, targetsAt: () => on, time: () => 1000 });
    state.select({ clips: [id] });
    nudge.move(1, 0);
    // The clip is not on the picture: nothing begins.
    expect(nudge.active).toBe(false);
    on = [{ clipId: id } as PickTarget];
    nudge.move(1, 0);
    expect(nudge.active).toBe(true);
    nudge.end();
    expect(nudge.active).toBe(false);
    nudge.move(0, 1);
    expect(nudge.cancel()).toBe(true);
    expect(nudge.cancel()).toBe(false);
    nudge.dispose();
  });
});

describe('typing the name of a track', () => {
  const input = (value: string) =>
    ({
      value,
      classList: { contains: (name: string) => name === 'tl-rename' },
    }) as unknown as HTMLInputElement;
  const press = (key: string, target: HTMLInputElement) =>
    ({ key, target, stopPropagation() {} }) as unknown as KeyboardEvent;

  it('keeps the name on Enter and the old one on Esc, drawing the rows each time', () => {
    const state = setUp();
    let drawn = 0;
    const renaming = new Renaming({ state, render: () => void drawn++, rendering: () => false });
    const track = state.timeline.video[0]!;
    renaming.start(track.id);
    expect(renaming.id).toBe(track.id);
    expect(drawn).toBe(1);
    renaming.key(press('Escape', input('Other')));
    expect(renaming.id).toBeNull();
    expect(state.timeline.video[0]!.name).toBe(track.name);
    renaming.start(track.id);
    renaming.key(press('Enter', input('Renamed')));
    expect(renaming.id).toBeNull();
    expect(state.timeline.video[0]!.name).toBe('Renamed');
    expect(drawn).toBe(4);
  });

  it('keeps the name when the field loses the focus, unless the rows are being drawn', () => {
    const state = setUp();
    let busy = true;
    const renaming = new Renaming({ state, render: () => {}, rendering: () => busy });
    const track = state.timeline.video[0]!;
    renaming.start(track.id);
    const blur = { target: input('Blurred') } as unknown as FocusEvent;
    renaming.blur(blur);
    expect(renaming.id).toBe(track.id);
    busy = false;
    renaming.blur(blur);
    expect(renaming.id).toBeNull();
    expect(state.timeline.video[0]!.name).toBe('Blurred');
  });
});
