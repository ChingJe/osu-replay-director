/**
 * The drags of an audio clip's strip: a fade set to its limit is accepted by the edit (also on a
 * clip whose length is off the frame grid), and a volume point's drag clears the snap guide when it
 * ends or is taken back and builds the snap targets once.
 */
import { describe, expect, it } from 'vitest';
import { clipPlaces } from '@ord/core/edit';
import type { AudioClip, PlayFacts } from '@ord/core/edit';
import { pointDrag } from '../src/studio/timeline/audio-drag.ts';
import { fadeDrag } from '../src/studio/timeline/fade-drag.ts';
import type { PointerHost } from '../src/studio/timeline/pointer.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const FRAME = 1000 / 60;
const GAME_AUDIO = 'gameplay-audio-1';

function setUp(facts: PlayFacts = FACTS) {
  const project = {
    timeline: newTimeline(undefined, facts),
    inOut: { in: null, out: null },
  } as StudioProject;
  const state = newState(project, facts);
  const guides: (number | null)[] = [];
  const counts = { markers: 0 };
  const host = (playhead: number): PointerHost => ({
    state,
    frameMs: () => FRAME,
    facts: () => facts,
    pxPerMs: () => 0.1,
    snapping: () => true,
    playhead: () => playhead,
    markers: () => {
      counts.markers++;
      return [];
    },
    timeAt: (x) => x / 0.1,
    laneAt: () => null,
    guide: (ms) => void guides.push(ms),
  });
  const clip = (): AudioClip => clipPlaces(state.timeline).get(GAME_AUDIO)!.clip as AudioClip;
  return { state, host, guides, counts, clip };
}

const at = (clientX: number, clientY = 0) =>
  ({ clientX, clientY, shiftKey: false }) as PointerEvent;

describe('the fade handles', () => {
  it('reach their limit on a clip whose length is off the frame grid, and the edit takes it', () => {
    // At 1.4× the game sound's length is a third of a frame off the grid.
    const facts: PlayFacts = { ...FACTS, play: { ...FACTS.play, clockRate: 1.4 } };
    for (const side of ['in', 'out'] as const) {
      const { state, host, clip } = setUp(facts);
      const source = clip() as { outPoint: number; inPoint: number };
      const length = (source.outPoint - source.inPoint) / 1.4;
      expect(Math.abs(length / FRAME - Math.round(length / FRAME))).toBeGreaterThan(0.1);
      // A new project's game sound already rises with the card before it: the other fade takes
      // its share of the length.
      const other = side === 'in' ? clip().fadeOutMs : clip().fadeInMs;
      const drag = fadeDrag(host(0), at(0), GAME_AUDIO, side);
      drag.move(at(10));
      // Far past the clip's end: the limit, which the edit must not refuse.
      drag.move(at(side === 'in' ? 1e7 : -1e7));
      expect(state.status ?? '').not.toContain('together');
      expect(drag.finish(at(0))).toBe(true);
      const fade = side === 'in' ? clip().fadeInMs : clip().fadeOutMs;
      expect(fade).toBeLessThanOrEqual(length - other);
      expect(fade).toBeGreaterThan(length - other - FRAME - 1e-6);
    }
  });
});

describe('the drag of a volume point', () => {
  function withPoint() {
    const env = setUp();
    const start = (env.clip() as { inPoint: number }).inPoint;
    env.state.edit({
      op: 'volumePoint',
      clip: GAME_AUDIO,
      action: { kind: 'add', at: start + 2000, db: 0 },
    });
    return { ...env, id: env.clip().volume[0]!.id };
  }
  const strip = { top: 0, height: 38 };

  it('clears the snap guide when it ends, and builds the snap targets once', () => {
    const { state, host, guides, counts, clip, id } = withPoint();
    const play = clip().start;
    // The playhead is where the pointer goes: the point snaps to it and the guide shows.
    const target = play + 3000;
    const drag = pointDrag(host(target), at((play + 2000) * 0.1), GAME_AUDIO, id, strip);
    drag.move(at((play + 2000) * 0.1 + 30, 10));
    drag.move(at(target * 0.1, 12));
    drag.move(at(target * 0.1, 14));
    expect(guides.some((g) => g !== null)).toBe(true);
    expect(counts.markers).toBe(1);
    expect(drag.finish(at(0))).toBe(true);
    expect(guides.at(-1)).toBeNull();
    expect(state.dragging).toBe(false);
  });

  it('clears the snap guide when it is taken back', () => {
    const { state, host, guides, clip, id } = withPoint();
    const play = clip().start;
    const drag = pointDrag(host(play + 3000), at((play + 2000) * 0.1), GAME_AUDIO, id, strip);
    drag.move(at((play + 3000) * 0.1, 14));
    expect(guides.some((g) => g !== null)).toBe(true);
    drag.cancel();
    expect(guides.at(-1)).toBeNull();
    expect(state.dragging).toBe(false);
  });
});
