/** The marks of the monitor's header: several plays at once, a draw priority, hidden tracks. */
import { defaultLayout } from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { monitorBadges } from '../src/studio/monitor/monitor-badges.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const layout = defaultLayout();

function planOf(timeline: ReturnType<typeof newTimeline>, at: number) {
  return framePlanAt(
    {
      timeline,
      facts: FACTS,
      preview: true,
      frameMs: 1000 / 60,
      elements: new Map(layout.elements.map((e) => [e.id, { type: e.type, asset: null }])),
      offline: new Map(),
      resolvedRects: new Map(
        layout.elements.map((e) => [e.id, e.rect ?? { x: 0, y: 0, width: 10, height: 10 }]),
      ),
      range: null,
    },
    at,
    at,
  );
}

describe('the monitor’s marks', () => {
  it('say nothing for a plain frame', () => {
    const timeline = newTimeline(layout, FACTS);
    expect(monitorBadges(timeline, planOf(timeline, 12_000))).toEqual([]);
    expect(monitorBadges(timeline, null)).toEqual([]);
  });

  it('say that a solo is for the preview only, first', () => {
    const timeline = newTimeline(layout, FACTS);
    expect(monitorBadges(timeline, null, true)).toEqual([
      expect.objectContaining({ id: 'solo', text: 'SOLO · PREVIEW ONLY' }),
    ]);
    expect(monitorBadges(timeline, null, false)).toEqual([]);
  });

  it('count the plays drawn at once and the work they make', () => {
    const timeline = newTimeline(layout, FACTS);
    const plan = planOf(timeline, 12_000);
    const play = plan.layers.find((layer) => layer.kind === 'play')!;
    const two = { ...plan, layers: [...plan.layers, { ...play, session: 'replay:another' }] };
    expect(monitorBadges(timeline, two)).toEqual([
      expect.objectContaining({ id: 'layers', text: '2 REPLAYS PLAYING · ~2× EXPORT WORK' }),
    ]);
  });

  it('show a draw priority on a track or a group, and hidden tracks and groups', () => {
    const timeline = newTimeline(layout, FACTS);
    timeline.video[0]!.priority = 3;
    expect(monitorBadges(timeline, null).map((badge) => badge.id)).toEqual(['priority']);
    timeline.video[0]!.priority = null;
    const group = timeline.groups.find((entry) => entry.kind === 'video')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    group.priority = -2;
    expect(monitorBadges(timeline, null).map((badge) => badge.id)).toEqual(['priority']);
    group.priority = null;
    group.hidden = true;
    expect(monitorBadges(timeline, null).map((badge) => badge.id)).toEqual(['hidden']);
    group.hidden = false;
    timeline.video[1]!.hidden = true;
    timeline.video[0]!.priority = 1;
    expect(monitorBadges(timeline, null).map((badge) => badge.id)).toEqual(['priority', 'hidden']);
  });
});
