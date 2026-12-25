/** A project that names a style for its failure effect opens with the slow motion. */
import { describe, expect, it } from 'vitest';
import { audioSchedule, onePlay } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import {
  withStoredFailStyle,
  withoutStoredFailStyle,
} from '../../../test-support/stored-failure.ts';
import { SAMPLE_FACTS } from './format-sample.ts';
import { openSample, sampleJson } from './format-sample-read.ts';

const stored = sampleJson('format-2', 'project.json').project;

const sound = (timeline: EditTimeline) =>
  audioSchedule(timeline, onePlay(SAMPLE_FACTS), {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    frameMs: 1000 / 60,
  });

describe('a project with a failure effect stored with a style', () => {
  const current = openSample(withoutStoredFailStyle(stored), SAMPLE_FACTS);

  it.each(['classic', 'freeze'])('keeps its time line and drops the style "%s"', (style) => {
    const read = openSample(withStoredFailStyle(stored, style), SAMPLE_FACTS);
    expect({ origin: read.origin, notes: read.notes }).toEqual({ origin: 'kept', notes: [] });
    // What is saved of it: neither field.
    expect(JSON.stringify(read.project)).toBe(JSON.stringify(current.project));
    const fail = read.project.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'fail');
    expect(fail).toBeDefined();
    expect(fail).not.toHaveProperty('style');
    expect(fail).not.toHaveProperty('theme');
    expect(sound(read.project.timeline)).toEqual(sound(current.project.timeline));
  });

  it('makes the time line again for a style no version had', () => {
    expect(openSample(withStoredFailStyle(stored, 'melt'), SAMPLE_FACTS).origin).toBe('rebuilt');
  });
});
