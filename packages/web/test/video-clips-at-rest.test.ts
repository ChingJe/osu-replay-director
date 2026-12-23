// A paused preview of several clips of one video comes to rest: it is drawn again only when the
// media say that something changed, and that ends, whatever the memory has room for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { FRAME_BYTES, openStudio } from './clips-studio.ts';
import type { Clocks } from './clips-studio.ts';

/** Turns without a change that are rest: more than the longest decode takes (a group is 50 frames). */
const QUIET_TURNS = 80;
/** How many redraws it may take to get there. */
const MOST_REDRAWS = 40;

let ticking = false;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  ticking = true;
  void (async () => {
    while (ticking) {
      vi.advanceTimersByTime(4);
      await nextTurn();
    }
  })();
});

afterEach(() => {
  ticking = false;
  vi.useRealTimers();
});

type Studio = Awaited<ReturnType<typeof openStudio>>;
type Shown = Record<string, number | null>;

/** Draws the clips standing at `clocks` with `draw`, again after each change; what they show at rest. */
async function rest(
  { media, work }: Studio,
  name: string,
  draw: () => Shown | Promise<Shown>,
): Promise<Shown> {
  let changed = false;
  const stop = media.subscribe(() => {
    changed = true;
  });
  let shown = await draw();
  let redraws = 0;
  for (let quiet = 0; quiet < QUIET_TURNS; quiet++) {
    if (changed) {
      changed = false;
      quiet = 0;
      expect(++redraws, `the redraws ${name}`).toBeLessThanOrEqual(MOST_REDRAWS);
      shown = await draw();
    }
    await work(1);
  }
  stop();
  return shown;
}

interface Room {
  readonly clips: number;
  readonly decoders: number;
  readonly frames: number;
}

/** Plays the clips, pauses, jumps and steps; after each the picture is drawn quickly, then exactly, or exactly at once. */
async function pauseJumpAndStep({ clips, decoders, frames }: Room, atOnce: boolean): Promise<void> {
  const studio = await openStudio({ decoders, frames });
  const { draw, exact, play, media, close } = studio;
  const at = (first: number): Clocks =>
    Object.fromEntries(Array.from({ length: clips }, (_, i) => [`clip ${i}`, first + i * 105]));
  draw(at(54));
  let before = (await play(at(54), 12, 3)).at(-1)!.shown;
  const moves = { paused: at(66), jumped: at(108), 'a step on': at(109), 'a step back': at(108) };
  for (const [move, clocks] of Object.entries(moves)) {
    const name = `${move}, ${clips} clips, ${decoders} decoders, ${frames} frames, ${atOnce ? 'exact at once' : 'quick first'}`;
    if (!atOnce) {
      const quick = await rest(studio, name, () => draw(clocks));
      if (frames >= clips) expect(quick, name).toEqual(clocks);
      for (const [clip, frame] of Object.entries(quick)) {
        // The frame it was on, or one of its own on the way.
        const own =
          frame === before[clip] || (frame! <= clocks[clip]! && frame! > clocks[clip]! - 60);
        expect(own, `${name}: ${clip} shows ${frame}`).toBe(true);
      }
    }
    before = await rest(studio, `${name}, exact`, () => exact(clocks));
    expect(before, name).toEqual(clocks);
    expect(media.frameBytes).toBeLessThanOrEqual(Math.max(frames, 2 * clips) * FRAME_BYTES);
  }
  await close();
}

describe('a paused preview of clips of one video', () => {
  it('keeps no more frames than fit when there is no room for one of each clip', async () => {
    const studio = await openStudio({ decoders: 2, frames: 2 });
    const clocks = { a: 60, b: 165, c: 270, d: 375 };
    const shown = await rest(studio, 'just opened', () => studio.draw(clocks));
    expect(studio.media.frameBytes).toBeLessThanOrEqual(2 * FRAME_BYTES);
    expect(Object.values(shown).filter((frame) => frame !== null)).toHaveLength(2);
    await studio.close();
  });

  it.each([1, 2, 3])('comes to rest on the frames of the time, %i decoders', async (decoders) => {
    const runs: Promise<void>[] = [];
    for (const clips of [1, 2, 3, 4, 6, 8]) {
      const budgets = new Set([0, 1, clips - 1, clips, clips + 1, 2 * clips, 12, 48]);
      for (const frames of budgets) {
        const room = { clips, decoders, frames };
        runs.push(pauseJumpAndStep(room, false), pauseJumpAndStep(room, true));
      }
    }
    const failed = (await Promise.allSettled(runs)).filter((run) => run.status === 'rejected');
    expect(failed.map(({ reason }) => String(reason).split('\n')[0])).toEqual([]);
  });
});
