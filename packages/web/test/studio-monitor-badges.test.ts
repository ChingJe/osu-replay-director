/** The marks of the monitor's header: several plays at once. */
import { framePlanAt, onePlay } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { monitorBadges } from '../src/studio/monitor/monitor-badges.ts';
import { rectsOf } from './monitor-fixtures.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

function planOf(timeline: ReturnType<typeof newTimeline>, at: number) {
  return framePlanAt(
    {
      timeline,
      facts: onePlay(FACTS),
      frameMs: 1000 / 60,
      offline: new Map(),
      resolvedRects: rectsOf(timeline),
    },
    at,
    at,
  );
}

describe('the monitor’s marks', () => {
  it('say nothing for a plain frame', () => {
    const timeline = newTimeline(undefined, FACTS);
    expect(monitorBadges(planOf(timeline, 12_000))).toEqual([]);
    expect(monitorBadges(null)).toEqual([]);
  });

  it('say that a solo is for the preview only, first', () => {
    expect(monitorBadges(null, true)).toEqual([
      expect.objectContaining({ id: 'solo', text: 'SOLO · PREVIEW ONLY' }),
    ]);
    expect(monitorBadges(null, false)).toEqual([]);
  });

  it('count the plays drawn at once and the work they make', () => {
    const timeline = newTimeline(undefined, FACTS);
    const plan = planOf(timeline, 12_000);
    const play = plan.layers.find((layer) => layer.kind === 'play')!;
    const two = { ...plan, layers: [...plan.layers, { ...play, session: 'replay:another' }] };
    expect(monitorBadges(two)).toEqual([
      expect.objectContaining({ id: 'layers', text: '2 replays playing · ~2× export work' }),
    ]);
  });

  it('count a results card out of step with the play, as an element out of step', () => {
    const timeline = newTimeline(undefined, FACTS);
    const clips = timeline.video.flatMap((track) => [...track.clips]);
    const play = clips.find((clip) => clip.kind === 'playfield')!;
    const card = clips.find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
    if (play.kind !== 'playfield' || card.kind !== 'scene') throw new Error('No such clips');
    card.start = play.start + 2000;
    card.replay = { inPoint: play.inPoint + 2000 };
    const at = card.start + 1000;
    expect(monitorBadges(planOf(timeline, at))).toEqual([]);
    card.replay = { inPoint: play.inPoint + 500 };
    expect(monitorBadges(planOf(timeline, at))).toEqual([
      expect.objectContaining({ id: 'layers', text: '2 replays playing · ~2× export work' }),
    ]);
  });
});
