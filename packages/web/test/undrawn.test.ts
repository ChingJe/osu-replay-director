/**
 * What a style could not draw is kept for each clip by itself, at the first moment met, until the
 * clip's look or place changes; the export's lines name the clips that have a record.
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
    log.note(one, 20_000, TOO_MUCH);
    log.note(one, 30_000, TOO_MUCH);
    expect(log.version).toBe(1);
    log.note(one, 12_400, TOO_MUCH);
    expect(log.version).toBe(2);
    expect(notDrawnAt(log.of(one)!)).toBe(
      'Not drawn at 0:12: this style draws too much in one frame.',
    );
    expect(log.of(two)).toBeUndefined();
    expect(log.clipsIn(timeline).map(({ clip }) => clip.id)).toEqual([one.id]);
    log.note(two, 1000, TOO_MUCH);
    expect(log.clipsIn(timeline).map(({ clip }) => clip.id)).toEqual([two.id, one.id]);
  });

  it('lets go of a record when the style, an option, the theme or the place changes', () => {
    const { one } = twoClips();
    const log = new UndrawnLog();
    log.note(one, 20_000, TOO_MUCH);
    const changed: ElementClip[] = [
      { ...one, styleId: 'builtin:pp.other' },
      { ...one, options: { ...one.options, showFc: false } },
      { ...one, theme: { ...one.theme, accent: '#010203' } },
      { ...one, start: one.start + 1 },
    ];
    for (const clip of changed) expect(log.of(clip)).toBeUndefined();
    expect(log.of({ ...one })).toBeDefined();
  });

  it('names a clip as the time line does, with the style’s name', () => {
    const { one } = twoClips();
    const found = { ...TOO_MUCH, atMs: 3_725_000 };
    expect(leftOutLine({ ...one, name: 'My pp' }, found, 'video')).toMatch(
      /^My pp \(style .+\) is not drawn in some frames, first at 1:02:05: this style draws too much in one frame\.$/,
    );
  });
});
