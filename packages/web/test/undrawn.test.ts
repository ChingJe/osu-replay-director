/**
 * What a style could not draw is kept for each clip by itself, at the first moment met, until what
 * a frame is made of changes or the clip draws at that moment; the export's lines name the clips
 * that have a record.
 */
import { describe, expect, it } from 'vitest';
import { FrameLimitError } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { UndrawnLog, leftOutLine, notDrawnAt, packFailure } from '../src/render/pack/undrawn.ts';
import { newTimeline } from './project-fixtures.ts';

const TOO_MUCH = packFailure('builtin:pp.classic', new FrameLimitError('over'));

/** The first element clip of a new time line, and a copy of it beside it. */
function twoClips(): { timeline: EditTimeline; one: ElementClip; two: ElementClip } {
  const timeline = structuredClone(newTimeline()) as EditTimeline;
  const one = elementClipsOf(timeline)[0]!;
  const two: ElementClip = { ...structuredClone(one), id: `${one.id}-copy` };
  timeline.video.push({ ...structuredClone(timeline.video[0]!), id: 'copy', clips: [two] });
  return { timeline, one, two };
}

describe('the log of what was not drawn', () => {
  it('gives the plain reason of a limit, and another for any other error', () => {
    expect(TOO_MUCH.reason).toBe('this style draws too much in one frame');
    expect(packFailure('a', new Error('boom')).reason).toBe('this style could not be drawn');
  });

  it('keeps the earliest moment of each clip, and only of the clip that was noted', () => {
    const { timeline, one, two } = twoClips();
    const log = new UndrawnLog();
    log.note(one.id, 20_000, TOO_MUCH);
    log.note(one.id, 30_000, TOO_MUCH);
    expect(log.version).toBe(1);
    log.note(one.id, 12_400, TOO_MUCH);
    expect(log.version).toBe(2);
    expect(notDrawnAt(log.of(one)!)).toBe(
      'Not drawn at 0:12: this style draws too much in one frame.',
    );
    expect(log.of(two)).toBeUndefined();
    expect(log.clipsIn(timeline).map(({ clip }) => clip.id)).toEqual([one.id]);
    log.note(two.id, 1000, TOO_MUCH);
    expect(log.clipsIn(timeline).map(({ clip }) => clip.id)).toEqual([two.id, one.id]);
  });

  it('lets go of a record once a frame of something else has been drawn without it', () => {
    const { one, two } = twoClips();
    const log = new UndrawnLog();
    const project = {};
    log.madeOf(project);
    log.note(one.id, 20_000, TOO_MUCH);
    log.note(two.id, 20_000, TOO_MUCH);
    log.madeOf(project);
    log.settle();
    expect(log.of(one)).toBeDefined();

    log.madeOf({});
    // Until a frame of it is drawn the old line stays, so that it does not blink.
    expect(log.of(one)).toBeDefined();
    const before = log.version;
    log.note(two.id, 30_000, TOO_MUCH);
    log.settle();
    expect(log.of(one)).toBeUndefined();
    expect(log.of(two)?.atMs).toBe(30_000);
    expect(log.version).toBeGreaterThan(before);
  });

  it('lets go of a record when the clip draws at that moment, and at no other', () => {
    const { one } = twoClips();
    const log = new UndrawnLog();
    log.note(one.id, 20_000, TOO_MUCH);
    log.drew(one.id, 19_000);
    expect(log.of(one)).toBeDefined();
    const before = log.version;
    log.drew(one.id, 20_000);
    expect(log.of(one)).toBeUndefined();
    expect(log.version).toBeGreaterThan(before);
  });

  it('names a clip as the time line does, with the style’s name', () => {
    const { one } = twoClips();
    const found = { ...TOO_MUCH, atMs: 3_725_000 };
    expect(leftOutLine({ ...one, name: 'My pp' }, found, 'video')).toMatch(
      /^My pp \(style .+\) is not drawn in some frames, first at 1:02:05: this style draws too much in one frame\.$/,
    );
  });

  it('cuts a very long name, so that the warning is not refused for its length', () => {
    const { one } = twoClips();
    const found = { ...TOO_MUCH, atMs: 0 };
    const line = leftOutLine({ ...one, name: 'n'.repeat(5000) }, found, 'video');
    expect(line.startsWith(`${'n'.repeat(99)}… (style `)).toBe(true);
  });
});
