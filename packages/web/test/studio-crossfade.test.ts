import { addCustomElement } from '../src/project/layout-edit.ts';
import { defaultLayout } from '@ord/core';
import { applyEdit, clipEnd } from '@ord/core/edit';
import type { EditTimeline, NewClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { crossfadeEdits } from '../src/studio/panel/clip-crossfade.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const FRAME = 1000 / 60;

/** The default time line with a text clip on a new track on top, from `start` for `duration`. */
function withText(start: number, duration: number) {
  const base = defaultLayout();
  const added = addCustomElement(base, 'text')!;
  const timeline = newTimeline(base, FACTS);
  const context = {
    facts: FACTS,
    frameMs: FRAME,
    mediaLengths: new Map<string, number>(),
    resolvedRects: new Map(),
  };
  const track = applyEdit(
    timeline,
    added.layout,
    { op: 'addTrack', kind: 'video', index: timeline.video.length, group: null },
    context,
  );
  if (!track.ok) throw new Error(track.reason);
  const clip: NewClip = {
    kind: 'element',
    start,
    disabled: false,
    name: null,
    fadeInMs: 0,
    fadeOutMs: 0,
    elementId: added.id,
    duration,
    follows: null,
    media: { inPoint: 0 },
    transform: {
      rect: null,
      position: { value: [0, 0], keys: [] },
      scale: { value: 1, keys: [] },
      rotation: { value: 0, keys: [] },
      opacity: { value: 1, keys: [] },
      crop: { value: [0, 0, 0, 0], keys: [] },
    },
  };
  const made = applyEdit(
    track.timeline,
    added.layout,
    { op: 'addClip', track: track.select![0]!, clip },
    context,
  );
  if (!made.ok) throw new Error(made.reason);
  const id = made.select![0]!;
  // Only the play and the text: the other clips of the default time line are in the way of the cases.
  const video = made.timeline.video.map((entry) => ({
    ...entry,
    clips: entry.clips.filter((c) => c.id === id || c.kind === 'playfield'),
  }));
  return { timeline: { ...made.timeline, video } as EditTimeline, id };
}

/** The playfield clip's range (video ms). */
function play(timeline: EditTimeline): { start: number; end: number } {
  const clip = timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'playfield')!;
  return { start: clip.start, end: clipEnd(clip, timeline.clockRate) };
}

describe('the crossfade over an overlap', () => {
  const { start, end } = play(newTimeline(defaultLayout(), FACTS));

  it('fades a clip that starts inside the one below in, across the shared time', () => {
    const { timeline, id } = withText(start + 1000, 2000);
    const found = crossfadeEdits(timeline, id, FRAME)!;
    expect(found.from).toBeCloseTo(start + 1000, 3);
    expect(found.to).toBeCloseTo(start + 3000, 3);
    const values = found.edits.flatMap((edit) => (edit.op === 'setProperty' ? [edit.value] : []));
    expect(values).toEqual([0, 1]);
  });

  it('fades a clip that ends inside the one below out', () => {
    const { timeline, id } = withText(start - 1000, 2000);
    const found = crossfadeEdits(timeline, id, FRAME)!;
    const values = found.edits.flatMap((edit) => (edit.op === 'setProperty' ? [edit.value] : []));
    expect(values).toEqual([1, 0]);
  });

  it('offers nothing for a clip that covers the one below on both sides', () => {
    const { timeline, id } = withText(start - 500, end - start + 1000);
    expect(crossfadeEdits(timeline, id, FRAME)).toBeNull();
  });

  it('offers nothing when the clips do not overlap', () => {
    const { timeline, id } = withText(end + 1000, 1000);
    expect(crossfadeEdits(timeline, id, FRAME)).toBeNull();
  });
});
