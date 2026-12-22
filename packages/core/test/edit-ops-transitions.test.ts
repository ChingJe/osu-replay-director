import { describe, expect, it } from 'vitest';
import type { EditTimeline, VideoTrack } from '../src/edit/edit-timeline.ts';
import { gameplay, timeline, transition, videoTrack } from './edit-fixtures.ts';
import { transitionSlots } from '../src/edit/settle-transitions.ts';
import { ok, refused, scenario } from './edit-ops-fixtures.ts';

function trackOf(line: EditTimeline, id: string): VideoTrack {
  return line.video.find((track) => track.id === id)!;
}

describe('adding, changing and deleting transitions', () => {
  it('adds a transition on a cut, on a first start and on a last end', () => {
    const line = scenario();
    const join = ok(line, {
      op: 'addTransition',
      track: 'main',
      kind: 'crossDissolve',
      durationMs: 1000,
      at: { edge: 'join', left: 'g1', right: 'g2', align: 'center' },
    });
    expect(join.label).toBe('Add Cross Dissolve');
    expect(trackOf(join.timeline, 'main').transitions).toHaveLength(1);
    expect(join.select).toEqual([trackOf(join.timeline, 'main').transitions[0]!.id]);
    const start = ok(join.timeline, {
      op: 'addTransition',
      track: 'main',
      kind: 'dipToBlack',
      durationMs: 500,
      at: { edge: 'start', clip: 'g1' },
    });
    const end = ok(start.timeline, {
      op: 'addTransition',
      track: 'main',
      kind: 'dipToBlack',
      durationMs: 500,
      at: { edge: 'end', clip: 'card' },
    });
    // In the order of the track.
    expect(trackOf(end.timeline, 'main').transitions.map((t) => t.at.edge)).toEqual([
      'start',
      'join',
      'end',
    ]);
  });

  it('replaces the transition that is already there', () => {
    const first = ok(scenario(), {
      op: 'addTransition',
      track: 'main',
      kind: 'crossDissolve',
      durationMs: 1000,
      at: { edge: 'join', left: 'g1', right: 'g2', align: 'end' },
    });
    const second = ok(first.timeline, {
      op: 'addTransition',
      track: 'main',
      kind: 'dipToBlack',
      durationMs: 600,
      at: { edge: 'join', left: 'g1', right: 'g2', align: 'start' },
    });
    const list = trackOf(second.timeline, 'main').transitions;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'dipToBlack', durationMs: 600 });
  });

  it('refuses a start where a clip touches (that is a cut), and a cut of clips that do not touch', () => {
    expect(
      refused(scenario(), {
        op: 'addTransition',
        track: 'main',
        kind: 'crossDissolve',
        durationMs: 1000,
        at: { edge: 'start', clip: 'g2' },
      }),
    ).toMatch(/put the transition on the cut/);
    expect(
      refused(scenario(), {
        op: 'addTransition',
        track: 'over',
        kind: 'crossDissolve',
        durationMs: 1000,
        at: { edge: 'join', left: 'e1', right: 'e2', align: 'center' },
      }),
    ).toMatch(/clips that touch/);
    expect(
      refused(scenario(), {
        op: 'addTransition',
        track: 'game',
        kind: 'crossDissolve',
        durationMs: 1000,
        at: { edge: 'start', clip: 'pa1' },
      }),
    ).toMatch(/video tracks/);
  });

  it('refuses edits on a locked track', () => {
    const line = scenario();
    trackOf(line, 'main').locked = true;
    expect(
      refused(line, {
        op: 'addTransition',
        track: 'main',
        kind: 'crossDissolve',
        durationMs: 1000,
        at: { edge: 'start', clip: 'g1' },
      }),
    ).toMatch(/locked/);
  });

  it('changes the kind, the length and the alignment, within the limits', () => {
    const added = ok(scenario(), {
      op: 'addTransition',
      track: 'main',
      kind: 'crossDissolve',
      durationMs: 1000,
      at: { edge: 'join', left: 'g1', right: 'g2', align: 'center' },
    });
    const id = trackOf(added.timeline, 'main').transitions[0]!.id;
    const kind = ok(added.timeline, {
      op: 'setTransition',
      transition: id,
      patch: { kind: 'dipToBlack' },
    });
    expect(kind.label).toBe('Change to Dip to Black');
    const length = ok(kind.timeline, {
      op: 'setTransition',
      transition: id,
      patch: { durationMs: 2000 },
    });
    const align = ok(length.timeline, {
      op: 'setTransition',
      transition: id,
      patch: { align: 'start' },
    });
    expect(trackOf(align.timeline, 'main').transitions[0]).toMatchObject({
      kind: 'dipToBlack',
      durationMs: 2000,
      at: { align: 'start' },
    });
    expect(
      refused(added.timeline, { op: 'setTransition', transition: id, patch: { durationMs: 100 } }),
    ).toBe('A transition is from 0.20 s to 3.00 s long');
    expect(
      refused(scenario(), {
        op: 'addTransition',
        track: 'main',
        kind: 'crossDissolve',
        durationMs: 199,
        at: { edge: 'start', clip: 'g1' },
      }),
    ).toBe('A transition is from 0.20 s to 3.00 s long');
    expect(refused(added.timeline, { op: 'setTransition', transition: 'nope', patch: {} })).toMatch(
      /no transition/,
    );
  });

  it('does not align a transition on a clip edge', () => {
    const added = ok(scenario(), {
      op: 'addTransition',
      track: 'main',
      kind: 'crossDissolve',
      durationMs: 1000,
      at: { edge: 'start', clip: 'g1' },
    });
    const id = trackOf(added.timeline, 'main').transitions[0]!.id;
    expect(
      refused(added.timeline, { op: 'setTransition', transition: id, patch: { align: 'end' } }),
    ).toMatch(/alignment/);
  });

  it('deletes a transition', () => {
    const added = ok(scenario(), {
      op: 'addTransition',
      track: 'main',
      kind: 'crossDissolve',
      durationMs: 1000,
      at: { edge: 'end', clip: 'card' },
    });
    const id = trackOf(added.timeline, 'main').transitions[0]!.id;
    const removed = ok(added.timeline, { op: 'removeTransition', transition: id });
    expect(trackOf(removed.timeline, 'main').transitions).toEqual([]);
  });
});

describe('transitions through other edits', () => {
  function withJoin(): EditTimeline {
    const line = scenario();
    trackOf(line, 'main').transitions = [
      transition('xd', 'crossDissolve', 1000, {
        edge: 'join',
        left: 'g1',
        right: 'g2',
        align: 'center',
      }),
      transition('out', 'dipToBlack', 500, { edge: 'end', clip: 'card' }),
    ];
    return line;
  }

  it('drops the transitions of a deleted clip', () => {
    const result = ok(withJoin(), { op: 'delete', clips: ['g2'], alone: false });
    expect(trackOf(result.timeline, 'main').transitions.map((t) => t.id)).toEqual(['out']);
    const card = ok(withJoin(), { op: 'delete', clips: ['card'], alone: true });
    expect(trackOf(card.timeline, 'main').transitions.map((t) => t.id)).toEqual(['xd']);
  });

  it('drops a join when its clips no longer touch', () => {
    // Trimming g1's end back leaves a gap between g1 and g2.
    const result = ok(withJoin(), {
      op: 'trim',
      clips: ['g1'],
      edge: 'end',
      to: 18_000,
      alone: true,
    });
    expect(trackOf(result.timeline, 'main').transitions.map((t) => t.id)).toEqual(['out']);
  });

  it('drops the transitions of a clip moved to another track', () => {
    const line = scenario();
    trackOf(line, 'over').transitions = [
      transition('t1', 'crossDissolve', 500, { edge: 'start', clip: 'e1' }),
    ];
    const result = ok(line, { op: 'move', clips: ['e1'], delta: 0, toTrack: 'cam', alone: true });
    expect(trackOf(result.timeline, 'over').transitions).toEqual([]);
  });

  it('keeps the transitions on the edges of a clip that moves or is trimmed', () => {
    const line = scenario();
    trackOf(line, 'over').transitions = [
      transition('t1', 'crossDissolve', 500, { edge: 'start', clip: 'e1' }),
      transition('t2', 'dipToBlack', 500, { edge: 'end', clip: 'e2' }),
    ];
    const moved = ok(line, { op: 'move', clips: ['e1'], delta: 1000, alone: true });
    expect(trackOf(moved.timeline, 'over').transitions.map((t) => t.id)).toEqual(['t1', 't2']);
    const trimmed = ok(line, {
      op: 'trim',
      clips: ['e2'],
      edge: 'end',
      to: 13_000,
      alone: true,
    });
    expect(trackOf(trimmed.timeline, 'over').transitions.map((t) => t.id)).toEqual(['t1', 't2']);
  });

  it('turns an edge into a join when a clip comes up against it, keeping the first clip’s', () => {
    const line = timeline({
      video: [
        videoTrack('t', [gameplay('a', 0, 1000, 11_000), gameplay('b', 11_000, 21_000, 31_000)], {
          transitions: [
            transition('ea', 'crossDissolve', 600, { edge: 'end', clip: 'a' }),
            transition('sb', 'dipToBlack', 400, { edge: 'start', clip: 'b' }),
          ],
        }),
      ],
    });
    const result = ok(line, { op: 'move', clips: ['b'], delta: -1000, alone: true });
    const list = trackOf(result.timeline, 't').transitions;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'ea',
      kind: 'crossDissolve',
      at: { edge: 'join', left: 'a', right: 'b', align: 'end' },
    });
    // With only the start, the join is aligned to start.
    line.video[0]!.transitions = [line.video[0]!.transitions[1]!];
    const start = ok(line, { op: 'move', clips: ['b'], delta: -1000, alone: true });
    expect(trackOf(start.timeline, 't').transitions[0]!.at).toEqual({
      edge: 'join',
      left: 'a',
      right: 'b',
      align: 'start',
    });
  });

  it('keeps a start with the left half and moves an end to the right half when a clip is cut', () => {
    const line = scenario();
    trackOf(line, 'main').transitions = [
      transition('in', 'crossDissolve', 500, { edge: 'start', clip: 'g1' }),
      transition('xd', 'crossDissolve', 1000, {
        edge: 'join',
        left: 'g1',
        right: 'g2',
        align: 'center',
      }),
    ];
    const result = ok(line, { op: 'split', clips: ['g1'], at: 10_000, alone: false });
    const list = trackOf(result.timeline, 'main').transitions;
    const right = result.select![0]!;
    expect(list.map((t) => t.id)).toEqual(['in', 'xd']);
    expect(list[0]!.at).toEqual({ edge: 'start', clip: 'g1' });
    // The join now has the right half on its left; the new cut has none.
    expect(list[1]!.at).toEqual({ edge: 'join', left: right, right: 'g2', align: 'center' });
  });

  it('keeps a join with the left half when the clip on its right is cut', () => {
    const line = scenario();
    trackOf(line, 'main').transitions = [
      transition('xd', 'crossDissolve', 1000, {
        edge: 'join',
        left: 'g1',
        right: 'g2',
        align: 'center',
      }),
    ];
    const result = ok(line, { op: 'split', clips: ['g2'], at: 30_000, alone: false });
    const list = trackOf(result.timeline, 'main').transitions;
    expect(list.map((t) => t.id)).toEqual(['xd']);
    // The cut at 30 s has none, and the join still joins the first clip to the left half.
    expect(list[0]!.at).toEqual({ edge: 'join', left: 'g1', right: 'g2', align: 'center' });
    const halves = trackOf(result.timeline, 'main').clips.filter((c) => c.kind === 'playfield');
    expect(halves.map((c) => c.id)).toContain('g2');
    expect(halves).toHaveLength(3);
  });
});

describe('the places a transition goes', () => {
  it('lists the first start, every cut and the last end, with what is already there', () => {
    const line = scenario();
    const main = trackOf(line, 'main');
    main.transitions = [
      transition('xd', 'crossDissolve', 1000, {
        edge: 'join',
        left: 'g1',
        right: 'g2',
        align: 'center',
      }),
    ];
    const slots = transitionSlots(main, line.clockRate);
    expect(slots.map((slot) => [slot.at.edge, slot.cut, slot.taken?.id ?? null])).toEqual([
      ['start', 0, null],
      ['join', 20_000, 'xd'],
      ['join', 40_000, null],
      ['end', 45_000, null],
    ]);
  });

  it('gives each clip alone both of its edges', () => {
    const line = scenario();
    const slots = transitionSlots(trackOf(line, 'over'), line.clockRate);
    expect(slots.map((slot) => [slot.at.edge, slot.cut])).toEqual([
      ['start', 5000],
      ['end', 8000],
      ['start', 12_000],
      ['end', 14_000],
    ]);
  });
});
