/** The volume box of a track's header: what is typed there, and what an empty box does. */
import { expect, it, vi } from 'vitest';
import { newState, newTimeline } from './project-fixtures.ts';
import { Renaming } from '../src/studio/timeline/renaming.ts';
import type { StudioProject } from '../src/project/project.ts';

it.each([
  ['', -12],
  ['loud', -12],
  ['-6', -6],
  ['-3 dB', -3],
  ['99', 12],
])('takes "%s" as %d dB on a track of -12 dB', (typed, expected) => {
  const state = newState({
    timeline: newTimeline(),
    inOut: { in: null, out: null },
  } as StudioProject);
  const track = state.timeline.audio[0]!.id;
  state.edit({ op: 'setTrack', track, patch: { volumeDb: -12 } });
  const render = vi.fn();
  const renaming = new Renaming({ state, render, rendering: () => false } as never);
  const target = { value: typed, dataset: { field: 'track-volume', track } };
  renaming.fieldChange({ target } as never);
  expect(state.timeline.audio[0]!.volumeDb).toBe(expected);
  // A box that is refused shows the track's volume again.
  expect(render).toHaveBeenCalledTimes(expected === -12 ? 1 : 0);
});
