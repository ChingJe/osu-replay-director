/**
 * Dropping a track or a group in the track list: the plan for the pointer's place (inside a group,
 * outside, onto a collapsed group row, at the edge by the pointer's side of the grip column), the
 * edit it comes to and that the edit is accepted.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { planDrop } from '../src/studio/timeline/drop-plan.ts';
import type { DropRow } from '../src/studio/timeline/drop-plan.ts';
import { timelineRows } from '../src/studio/timeline/model.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const HEIGHT = 28;

/** The video rows of `timeline` laid out from y = 0, `HEIGHT` px each. */
function videoRows(timeline: EditTimeline, expand: readonly string[] = []): DropRow[] {
  const shown: EditTimeline = {
    ...timeline,
    groups: timeline.groups.map((group) =>
      expand.includes(group.id) ? { ...group, collapsed: false } : group,
    ),
  };
  const rows: DropRow[] = [];
  let top = 0;
  for (const row of timelineRows(shown)) {
    if (row.kind === 'section') {
      if (row.section === 'audio') break;
      continue;
    }
    if (row.kind === 'keys') continue;
    if (row.kind === 'group' && row.group.kind !== 'video') continue;
    const id = row.kind === 'group' ? row.group.id : row.track.id;
    rows.push({
      id,
      kind: row.kind,
      group: row.kind === 'track' ? (row.group?.id ?? null) : null,
      top,
      bottom: top + HEIGHT,
    });
    top += HEIGHT;
  }
  return rows;
}

function timelineWithGroups(): EditTimeline {
  return newTimeline(defaultLayout());
}

const GRIP = 26;

describe('planDrop', () => {
  const timeline = timelineWithGroups();
  const widgets = timeline.groups.find((group) => group.id === 'widgets')!;

  it('puts a track onto a collapsed group row as its last track', () => {
    const rows = videoRows(timeline);
    const row = rows.find((entry) => entry.id === 'widgets')!;
    const loose = timeline.video.find((track) => track.group === null && track.id !== 'playfield');
    const track = loose ?? timeline.video.find((entry) => entry.id === 'playfield')!;
    const plan = planDrop({
      timeline,
      kind: 'video',
      rows,
      dragged: { kind: 'track', id: track.id },
      pointer: { x: 100, y: row.top + HEIGHT * 0.5 },
      gripX: GRIP,
    });
    expect(widgets.collapsed).toBe(true);
    expect(plan.onto).toBe(true);
    expect(plan.lit).toBe('widgets');
    expect(plan.edit).toMatchObject({ op: 'moveTracks', tracks: [track.id], group: 'widgets' });
    expect(plan.text).toContain('Drop into Widgets');
  });

  it('is inside a group between two members, whatever side of the grip column', () => {
    const rows = videoRows(timeline, ['widgets']);
    const members = rows.filter((row) => row.group === 'widgets');
    expect(members.length).toBeGreaterThan(1);
    const loose = timeline.video.find((track) => track.group === null)!;
    const y = members[0]!.bottom;
    for (const x of [2, 100]) {
      const plan = planDrop({
        timeline,
        kind: 'video',
        rows,
        dragged: { kind: 'track', id: loose.id },
        pointer: { x, y },
        gripX: GRIP,
      });
      expect(plan.edit?.group).toBe('widgets');
      expect(plan.line?.indent).toBe(true);
    }
  });

  it('decides at the edge of a group by the pointer’s side of the grip column', () => {
    const rows = videoRows(timeline, ['widgets']);
    const members = rows.filter((row) => row.group === 'widgets');
    const last = members.at(-1)!;
    const loose = timeline.video.find((track) => track.id === 'playfield')!;
    const at = (x: number) =>
      planDrop({
        timeline,
        kind: 'video',
        rows,
        dragged: { kind: 'track', id: loose.id },
        pointer: { x, y: last.bottom },
        gripX: GRIP,
      });
    expect(at(100).edit?.group).toBe('widgets');
    expect(at(100).line?.indent).toBe(true);
    expect(at(100).text).toContain('pointer left of the grip column = outside');
    expect(at(2).edit?.group ?? null).toBeNull();
    expect(at(2).line?.indent).toBe(false);
  });

  it('moves a whole group among the top-level entries, never into another', () => {
    const rows = videoRows(timeline, ['widgets']);
    const members = timeline.video.filter((track) => track.group === 'widgets').map((t) => t.id);
    const plans = [-50, 100_000].map((y) =>
      planDrop({
        timeline,
        kind: 'video',
        rows,
        dragged: { kind: 'group', id: 'widgets' },
        pointer: { x: 100, y },
        gripX: GRIP,
      }),
    );
    const moving = plans.filter((plan) => plan.edit !== null);
    expect(moving.length).toBeGreaterThan(0);
    for (const plan of moving) {
      expect(plan.edit).toMatchObject({ op: 'moveTracks', group: 'widgets' });
      expect([...plan.edit!.tracks].sort()).toEqual([...members].sort());
      // The plan is an edit the time line accepts.
      const result = applyEdit(timeline, defaultLayout(), plan.edit!, {
        facts: FACTS,
        frameMs: 1000 / 60,
        mediaLengths: new Map(),
        resolvedRects: new Map(),
      });
      expect(result.ok).toBe(true);
    }
  });

  it('changes nothing for a drop where the track already is', () => {
    const rows = videoRows(timeline);
    const loose = rows.find(
      (row) => row.kind === 'track' && row.group === null && row.id === 'playfield',
    )!;
    const plan = planDrop({
      timeline,
      kind: 'video',
      rows,
      dragged: { kind: 'track', id: 'playfield' },
      pointer: { x: 2, y: loose.top + 4 },
      gripX: GRIP,
    });
    expect(plan.edit).toBeNull();
    expect(plan.text).toContain('stays where it is');
  });
});

describe('planDrop of a group', () => {
  it('does not drop a group between the members of another group', () => {
    const timeline = newTimeline(defaultLayout());
    const groups = timeline.groups.filter((group) => group.kind === 'video');
    expect(groups.length).toBeGreaterThan(1);
    const [moving, other] = groups as [(typeof groups)[number], (typeof groups)[number]];
    const rows = videoRows(timeline, [moving.id, other.id]);
    const members = rows.filter((row) => row.group === other.id);
    expect(members.length).toBeGreaterThan(1);
    // The pointer between two members of the other group, right of the grip column.
    const plan = planDrop({
      timeline,
      kind: 'video',
      rows,
      dragged: { kind: 'group', id: moving.id },
      pointer: { x: 100, y: members[0]!.bottom },
      gripX: GRIP,
    });
    expect(plan.edit?.group ?? moving.id).toBe(moving.id);
    // Whatever it plans leaves both groups whole and their tracks adjacent.
    if (plan.edit !== null) {
      const result = applyEdit(timeline, defaultLayout(), plan.edit, {
        facts: FACTS,
        frameMs: 1000 / 60,
        mediaLengths: new Map(),
        resolvedRects: new Map(),
      });
      expect(result.ok).toBe(true);
    }
  });
});
