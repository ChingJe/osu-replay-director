/** The edits of a comparison whose first play starts later and ends sooner than the second. */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, VideoTransition } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { stepOfClip } from '../src/edit/replay.ts';
import { STRUCTURE_IDS } from '../src/edit/structure-tracks.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { element, transition, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { fields, to } from './two-plays-fixtures.ts';
import type { Cut } from './two-plays-fixtures.ts';

const FIRST = [5000, 40_000] as const;
const SECOND = [1000, 61_000] as const;
const CONTEXT: EditContext = { ...CTX, facts: to(FIRST, SECOND) };

/** Both plays in step: beatmap time 1000 is 3000 ms into the video. */
const playing = (
  first: readonly Cut[] = [[7000, ...FIRST]],
  other: readonly Cut[] = [[3000, ...SECOND]],
) => {
  const value = fields(first, other, [FIRST, SECOND]);
  value.video[0]!.id = STRUCTURE_IDS.playfield;
  return value;
};

const versus = (start: number, duration: number, inPoint: number | null, id = 'versus') =>
  element(id, 'comparison', start, duration, {
    replay: inPoint === null ? null : { inPoint },
  });

function compared(...clip: Parameters<typeof versus>): EditTimeline {
  const value = playing();
  value.video.push(videoTrack('versus-track', [versus(...clip)]));
  expect(problemOf(value)).toBeNull();
  return value;
}

const versusIn = (value: EditTimeline) => clipOf(value, 'versus') as ElementClip;
const edited = (value: EditTimeline, edit: TimelineEdit) =>
  versusIn(ok(value, edit, CONTEXT).timeline);
const setReplay = (patch: Extract<TimelineEdit, { op: 'setReplay' }>['patch']): TimelineEdit => ({
  op: 'setReplay',
  clips: ['versus'],
  patch,
});

describe('a comparison of plays of different lengths', () => {
  it('is trimmed back to the start of the play that starts first', () => {
    const trim = (end: number): TimelineEdit => ({
      op: 'trim',
      clips: ['versus'],
      edge: 'start',
      to: end,
      alone: false,
    });
    const value = compared(9000, 10_000, 7000);
    expect(edited(value, trim(3000))).toMatchObject({
      start: 3000,
      duration: 16_000,
      replay: { inPoint: 1000 },
    });
    expect(refused(value, trim(2000), CONTEXT)).toContain('the replay begins there');
  });

  it('has its start set anywhere either play has something to show', () => {
    const value = compared(9000, 10_000, 7000);
    const from = (startsAt: number) => edited(value, setReplay({ startsAt })).replay!.inPoint;
    expect([0, 2000, 50_000, 99_000].map(from)).toEqual([1000, 2000, 50_000, 61_000]);
  });

  it('is matched to the play that is there, and to the later end past both', () => {
    for (const [start, inPoint] of [
      [3500, 1500],
      [20_000, 18_000],
      [45_000, 43_000],
      [70_000, 61_000],
    ] as const) {
      const value = compared(start, 1000, 7000);
      expect(edited(value, setReplay({ startsAt: 'match' })).replay, `at ${start}`).toEqual({
        inPoint,
      });
      expect(stepOfClip(value, versusIn(value))).toBe(inPoint);
    }
  });

  it('goes by the first play where both are there and out of step', () => {
    const value = playing([[7000, ...FIRST]], [[4000, ...SECOND]]);
    value.video.push(videoTrack('versus-track', [versus(20_000, 1000, null)]));
    expect(edited(value, setReplay({ source: 'replay' })).replay).toEqual({ inPoint: 18_000 });
    expect(edited(compared(20_000, 1000, 7000), setReplay({ startsAt: 'match' })).replay).toEqual({
      inPoint: 18_000,
    });
  });

  it('reads the replay again from where it is, also where only the second play goes on', () => {
    for (const [start, duration, inPoint] of [
      [3500, 1000, 1500],
      [45_000, 5000, 43_000],
      // Held so that it ends with the longer play.
      [45_000, 30_000, 31_000],
    ] as const) {
      const value = compared(start, duration, null);
      expect(edited(value, setReplay({ source: 'replay' })).replay, `at ${start}`).toEqual({
        inPoint,
      });
    }
  });

  it('has source for a transition as long as either play goes on', () => {
    const joined = (cut: number, join: Partial<VideoTransition['at']>) => {
      const track = videoTrack(
        'versus-track',
        [versus(cut - 1000, 1000, cut - 3000), versus(cut, 1000, cut - 2000, 'after')],
        {
          transitions: [
            transition('x', 'crossDissolve', 400, {
              edge: 'join',
              left: 'versus',
              right: 'after',
              align: 'center',
              ...join,
            } as VideoTransition['at']),
          ],
        },
      );
      return trackTransitions(track, 1, 20, playing())[0]!.held;
    };
    // Past the end of the first play, before its start, and at the ends of the longer one.
    expect(joined(50_000, {})).toEqual({ left: 0, right: 0 });
    expect(joined(5000, {})).toEqual({ left: 0, right: 0 });
    expect(joined(63_000, {}).left).toBe(200);
    expect(joined(3000, {}).right).toBe(200);
  });

  it('is as long as the plays under it together when it is added', () => {
    const added = (value: EditTimeline, at: number) => {
      const result = ok(value, { op: 'addElement', type: 'comparison', at }, CONTEXT);
      const clip = clipOf(result.timeline, result.select![0]!) as ElementClip;
      return [clip.start, clip.duration, clip.replay!.inPoint];
    };
    for (const at of [3500, 20_000, 50_000]) {
      expect(added(playing(), at), `at ${at}`).toEqual([3000, 60_000, 1000]);
    }
    // A second out of step, the plays are of no one comparison.
    expect(added(playing(undefined, [[4000, ...SECOND]]), 20_000)).toEqual([7000, 35_000, 5000]);
    // The second play is seen only after the first one is over.
    const apart = playing(undefined, [[50_000, 48_000, 61_000]]);
    expect(added(apart, 20_000)).toEqual([7000, 35_000, 5000]);
  });

  it('leaves every other new element as long as the play it is over', () => {
    const value = playing(undefined, [[20_000, 18_000, 61_000]]);
    const lengthOf = (type: 'comparison' | 'score') => {
      const result = ok(value, { op: 'addElement', type, at: 10_000 }, CONTEXT);
      const { start, duration } = clipOf(result.timeline, result.select![0]!) as ElementClip;
      return [start, duration];
    };
    expect(lengthOf('comparison')).toEqual([7000, 56_000]);
    expect(lengthOf('score')).toEqual([7000, 35_000]);
  });

  it('keeps what it shows of the longer play when the plays are fitted again', () => {
    const value = compared(3000, 60_000, 1000);
    const same = versusIn(fitTimelineToPlay(value, to(FIRST, SECOND)));
    expect(same).toEqual(versusIn(value));
    const shorter = versusIn(fitTimelineToPlay(value, to([5000, 30_000], SECOND)));
    expect(shorter).toMatchObject({ start: 3000, duration: 60_000, replay: { inPoint: 1000 } });
    const longer = versusIn(fitTimelineToPlay(value, to(FIRST, [1000, 70_000])));
    expect(longer).toMatchObject({ start: 3000, duration: 69_000, replay: { inPoint: 1000 } });
  });
});

describe('what a comparison compares', () => {
  const both = (): EditTimeline => {
    const value = compared(3000, 5000, 1000);
    value.video.push(videoTrack('other-track', [versus(9000, 10_000, 7000, 'other')]));
    expect(problemOf(value)).toBeNull();
    return value;
  };
  const scored = (value: EditTimeline): EditTimeline =>
    ok(
      value,
      { op: 'setLook', clips: ['versus'], option: { key: 'compare', value: 'score' } },
      CONTEXT,
    ).timeline;

  it('is chosen on one clip, and no other changes', () => {
    const before = both();
    const after = scored(before);
    expect(versusIn(after).options.compare).toBe('score');
    expect(clipOf(after, 'other')).toEqual(clipOf(before, 'other'));
  });

  it('stays for another built-in style, and when the options are reset', () => {
    const value = scored(both());
    const styled = edited(value, {
      op: 'setLook',
      clips: ['versus'],
      styleId: 'builtin:comparison.riso',
    });
    expect([styled.styleId, styled.options.compare]).toEqual(['builtin:comparison.riso', 'score']);
    const reset = edited(value, { op: 'setLook', clips: ['versus'], resetOptions: true });
    expect(reset.options.compare).toBe('score');
  });

  it('is an option like the others on an element of another type', () => {
    const arc = BUILTIN_STYLES.get('builtin:comparison.arc')!;
    const compare = arc.options.filter(({ key }) => key === 'compare');
    const own = { ...BUILTIN_STYLES.defaultOf('pp')!, id: 'example:pp.own', options: compare };
    const styles = createStyleRegistry([...BUILTIN_STYLES.styles, own]);
    const value = both();
    const chosen = { styleId: own.id, options: { compare: 'score' } };
    value.video.push(videoTrack('own-track', [element('figure', 'pp', 3000, 1000, chosen)]));
    const reset: TimelineEdit = { op: 'setLook', clips: ['figure'], resetOptions: true };
    const after = ok(value, reset, { ...CONTEXT, styles }).timeline;
    expect((clipOf(after, 'figure') as ElementClip).options).toEqual({ compare: 'pp' });
  });

  it('is the pp for a clip that never chose, also in another style', () => {
    const styled = edited(both(), {
      op: 'setLook',
      clips: ['versus'],
      styleId: 'builtin:comparison.riso',
    });
    expect(styled.options.compare).toBe('pp');
  });
});
