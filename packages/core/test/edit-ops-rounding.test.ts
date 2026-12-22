/**
 * Edits on the grid of a 60 fps project, whose frame length has no exact binary value: what the
 * arithmetic leaves over is not taken for a clip before the start of the video or one too short.
 */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import { MIN_SEGMENT_MS } from '../src/edit/play-facts.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { audioTrack, element, gameplay, media, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, clipOf, ok, refused } from './edit-ops-fixtures.ts';

const FRAME = 1000 / 60;
const CONTEXT = { ...CTX, frameMs: FRAME };

/** Applies `edits` one after the other, each checked by `ok`. */
const after = (from: EditTimeline, edits: readonly TimelineEdit[]): EditTimeline =>
  edits.reduce((now, edit) => ok(now, edit, CONTEXT).timeline, from);

describe('an edit that leaves a rounding error', () => {
  it('closes the clips after a deleted one up to the start of the video, at any length', () => {
    for (let frames = 60; frames < 400; frames++) {
      const cut = frames * FRAME;
      // The clip after starts where the one before ends: a sum, not a multiple of the frame.
      const first = [
        element('a', 'text', 0, cut / 3),
        element('b', 'text', cut / 3, (cut * 2) / 3),
      ];
      const next = element('c', 'text', cut / 3 + (cut * 2) / 3, 1000);
      const made = after(
        timeline({
          video: [videoTrack('over', [...first, next])],
          audio: [audioTrack('voice', [media('m', cut, 1000)])],
        }),
        [
          { op: 'rippleDelete', clips: ['b'], alone: false },
          { op: 'rippleDelete', clips: ['a'], alone: false },
        ],
      );
      expect(clipOf(made, 'c')!.start).toBeGreaterThanOrEqual(0);
      expect(clipOf(made, 'c')!.start).toBeCloseTo(0, 6);
    }
  });

  it('splits a clip six frames, the shortest a part may be, before its end', () => {
    for (let frames = 12; frames < 600; frames++) {
      const start = frames * FRAME;
      const from = timeline({ video: [videoTrack('over', [element('a', 'text', start, 3000)])] });
      const made = ok(
        from,
        { op: 'split', clips: ['a'], at: start + 3000 - 6 * FRAME, alone: false },
        CONTEXT,
      );
      expect(clipOf(made.timeline, made.select![0]!)).toMatchObject({
        duration: expect.closeTo(100, 6),
      });
    }
  });

  it('splits the play as near to its end as a part may be, at any clock rate', () => {
    for (const clockRate of [0.75, 1.33, 1.5]) {
      for (let frames = 0; frames < 300; frames++) {
        const start = frames * FRAME;
        const from = timeline({
          clockRate,
          video: [videoTrack('playfield', [gameplay('g', start, 1000, 21_000)])],
        });
        // The frame length that puts this time on the grid.
        const at = start + (20_000 - MIN_SEGMENT_MS) / clockRate;
        const context = { ...CONTEXT, frameMs: at / Math.round(at / FRAME) };
        const made = ok(from, { op: 'split', clips: ['g'], at, alone: false }, context);
        const part = clipOf(made.timeline, made.select![0]!) as PlayfieldClip;
        expect(part.outPoint - part.inPoint).toBeCloseTo(MIN_SEGMENT_MS, 6);
      }
    }
  });

  it('still refuses what is really too early or too short', () => {
    const from = timeline({ video: [videoTrack('over', [element('a', 'text', 1000, 3000)])] });
    refused(from, { op: 'split', clips: ['a'], at: 1000 + 5 * FRAME, alone: false }, CONTEXT);
  });
});
