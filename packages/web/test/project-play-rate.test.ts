/** A kept project opened for a play at another rate: its In and Out marks stay on the same beatmap time. */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { clipEnd, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { projectOf } from '../src/project/project-of.ts';
import {
  FACTS,
  loadProject,
  openProject,
  PLAYER_DIM,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';

const SCENES = builtinSceneLooks();

/** A 60 s play of beatmap time, so that a rate changes its length a lot. */
const LONG: PlayFacts = { ...FACTS, play: { ...FACTS.play, start: 1000, end: 61_000 } };
const at = (rate: number): PlayFacts => ({ ...LONG, play: { ...LONG.play, clockRate: rate } });

/** Where a video time is, in beatmap time inside the play and as it is outside it. */
function placeOf(project: ReturnType<typeof loadProject>, t: number): number {
  const play = project.timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'playfield');
  if (play?.kind !== 'playfield') throw new Error('no play');
  const end = clipEnd(play, project.timeline.clockRate);
  if (t < play.start) return t;
  if (t <= end) return 1e7 + play.inPoint + (t - play.start) * project.timeline.clockRate;
  return 2e7 + (t - end);
}

function reopened(from: number, to: number, marks: { in: number | null; out: number | null }) {
  const store = projectMemory();
  const first = { ...loadProject('auto:1', SCENES, store, at(from)), inOut: marks };
  saveProject('auto:1', first, store);
  const made = projectOf(
    openProject('auto:1', SCENES, store),
    DEFAULT_TIMELINE_RULES,
    at(to),
    PLAYER_DIM,
  );
  return { first, made };
}

describe('the marks of a project opened for a play at another rate', () => {
  for (const [from, to] of [
    [1, 1.3],
    [1.5, 0.75],
    [0.75, 1],
  ] as const) {
    it(`keep their beatmap time, ${from} to ${to}`, () => {
      const { first, made } = reopened(from, to, { in: 20_000, out: 50_000 / from });
      expect(made.origin).toBe('fitted');
      const { inOut } = made.project;
      expect(
        Math.abs(placeOf(made.project, inOut.in!) - placeOf(first, 20_000)),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(placeOf(made.project, inOut.out!) - placeOf(first, 50_000 / from)),
      ).toBeLessThanOrEqual(1);
    });
  }

  it('are not moved by a play of the same rate', () => {
    const { made } = reopened(1.5, 1.5, { in: 12_345.678, out: 30_000.5 });
    expect(made.project.inOut).toStrictEqual({ in: 12_345.678, out: 30_000.5 });
  });
});
