/**
 * How a frame renderer gets to the frames it is asked for (`FrameRun`): in order, by a jump, and
 * from where an earlier warm-up left the playbacks. The compositor is replaced by a world that
 * remembers every frame it went through since the playbacks started (a hash chain), so a frame
 * drawn after going on from an earlier position is compared with the same frame of a run from the
 * start: they are the same exactly when no frame was left out or gone through twice.
 */
import { describe, expect, it } from 'vitest';
import { Abandoned, FrameRun } from '../src/export/frame-run.ts';
import type { FrameSteps, RunOptions } from '../src/export/frame-run.ts';
import { continuingKeys } from '../src/export/warm-up.ts';
import type { Layer } from '@ord/core/edit';

/** The first frame the play (the thing that goes on from frame to frame) is in. */
const PLAY_FROM = 10;
/** The frames after it: a long play, and the gaps a hash chain can show. */
const NEAR = 90;

/** A hash of the state and a frame: another order, or a frame more or fewer, gives another. */
const chain = (state: number, frame: number): number =>
  Math.imul(state ^ (frame + 0x9e3779b9), 0x85ebca6b) >>> 0;

/** A world and the steps the run takes in it. */
function world() {
  const log: string[] = [];
  const state = { value: 0, disposed: false, disposedAfter: undefined as number | undefined };
  const drawn = new Map<number, number>();
  const fails = { advanceAt: -1 };
  const steps: FrameSteps = {
    restart: () => {
      log.push('restart');
      state.value = 0;
    },
    keysAt: (frame) =>
      continuingKeys(
        frame >= PLAY_FROM ? [{ kind: 'play', session: 'main' } as unknown as Layer] : [],
      ),
    advance: (frame) => {
      if (frame === fails.advanceAt) throw new Error('the frame went wrong');
      log.push(`advance ${frame}`);
      // Before the play there is nothing that goes on: the run starts from nothing again.
      state.value = frame >= PLAY_FROM ? chain(state.value, frame) : 0;
      if (state.disposedAfter !== undefined && frame >= state.disposedAfter) state.disposed = true;
    },
    draw: async (frame) => {
      log.push(`draw ${frame}`);
      state.value = frame >= PLAY_FROM ? chain(state.value, frame) : 0;
      drawn.set(frame, state.value);
    },
    disposed: () => state.disposed,
  };
  return { steps, log, state, drawn, fails };
}

/** What frame `index` looks like when every frame before it was gone through once, in order, from the start. */
async function reference(index: number): Promise<number> {
  const { steps, drawn } = world();
  await new FrameRun(steps).render(index);
  return drawn.get(index)!;
}

const advanced = (log: readonly string[]): number[] =>
  log
    .filter((line) => line.startsWith('advance '))
    .map((line) => Number(line.slice('advance '.length)));
const restarts = (log: readonly string[]): number =>
  log.filter((line) => line === 'restart').length;
const exactly: RunOptions = {};
const quickly: RunOptions = { warmUpFrames: NEAR };

describe('a frame after a jump', () => {
  it('goes through the frames the play has been running over, and no others', async () => {
    const { steps, log } = world();
    const exact = await new FrameRun(steps).render(300);
    expect(exact).toBe(true);
    expect(restarts(log)).toBe(1);
    expect(advanced(log)).toEqual(Array.from({ length: 300 - PLAY_FROM }, (_, i) => PLAY_FROM + i));
  });

  it('goes on from the frame it is exactly at, and is the same frame as one from the start', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    log.length = 0;
    expect(await run.render(500)).toBe(true);
    // Only the frames between, from the one after the frame drawn: no start over.
    expect(restarts(log)).toBe(0);
    expect(advanced(log)).toEqual(Array.from({ length: 199 }, (_, i) => 301 + i));
    expect(drawn.get(500)).toBe(await reference(500));
  });

  it('goes on from the frame it is at for the very next frame too, with nothing to go through', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    log.length = 0;
    expect(await run.render(301)).toBe(true);
    expect(log).toEqual(['draw 301']);
    expect(drawn.get(301)).toBe(await reference(301));
  });

  it('starts over for a jump back', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    log.length = 0;
    await run.render(200);
    expect(restarts(log)).toBe(1);
    expect(drawn.get(200)).toBe(await reference(200));
  });

  it('starts over after an edit, which may have changed what the play went through', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    run.invalidate();
    log.length = 0;
    await run.render(400);
    expect(restarts(log)).toBe(1);
    expect(advanced(log)[0]).toBe(PLAY_FROM);
    expect(drawn.get(400)).toBe(await reference(400));
  });

  it('is exact after a quick draw only from the frame it can go on from, and a quick start leaves it nowhere exact', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    log.length = 0;
    // Far from the exact place: a quick start of its own, not the video's frame.
    expect(await run.render(700, quickly)).toBe(false);
    expect(restarts(log)).toBe(1);
    expect(advanced(log)).toEqual(Array.from({ length: NEAR }, (_, i) => 700 - NEAR + i));
    log.length = 0;
    // Nowhere exact now: the exact frame starts over, and is the video's own.
    expect(await run.render(800, exactly)).toBe(true);
    expect(restarts(log)).toBe(1);
    expect(drawn.get(800)).toBe(await reference(800));
  });

  it('goes on from the exact place for a quick draw that is no further than its warm-up, which is then the exact frame', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    log.length = 0;
    expect(await run.render(350, quickly)).toBe(true);
    expect(restarts(log)).toBe(0);
    expect(drawn.get(350)).toBe(await reference(350));
    // And the next exact frame goes on from it.
    log.length = 0;
    expect(await run.render(360)).toBe(true);
    expect(restarts(log)).toBe(0);
  });

  it('is not exact for a frame drawn again, or one that skips frames while following', async () => {
    const { steps } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    expect(await run.render(300, { jump: 'follow' })).toBe(false);
    expect(await run.render(310, { jump: 'follow' })).toBe(false);
    // Nowhere exact after those: the next jump starts over.
    const next = world();
    const again = new FrameRun(next.steps);
    await again.render(300);
    await again.render(310, { jump: 'follow' });
    next.log.length = 0;
    await again.render(400);
    expect(restarts(next.log)).toBe(1);
  });

  it('is the frame of the video for every jump of a long run of them, whichever way it went', async () => {
    const { steps, drawn } = world();
    const run = new FrameRun(steps);
    for (const frame of [40, 41, 120, 119, 700, 705, 20, 900, 901, 5000]) {
      await run.render(frame);
      expect(drawn.get(frame), `frame ${frame}`).toBe(await reference(frame));
    }
  });
});

describe('a warm-up that is given up', () => {
  it('ends as abandoned, and the next one goes on from where it stopped', async () => {
    const { steps, log, drawn } = world();
    const run = new FrameRun(steps);
    // The caller moves on once the play has been gone through for a while.
    await expect(
      run.render(500, { abandon: () => advanced(log).length >= 60 }),
    ).rejects.toBeInstanceOf(Abandoned);
    expect(log.some((line) => line.startsWith('draw'))).toBe(false);
    const reached = Math.max(...advanced(log));
    log.length = 0;
    expect(await run.render(500)).toBe(true);
    expect(restarts(log)).toBe(0);
    expect(advanced(log)[0]).toBe(reached + 1);
    expect(drawn.get(500)).toBe(await reference(500));
  });

  it('starts over when it was given up before the search for its start ended', async () => {
    const { steps, log } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    // A jump back, given up at once: the playbacks were wiped by the start.
    await expect(run.render(200, { abandon: () => true })).rejects.toBeInstanceOf(Abandoned);
    log.length = 0;
    await run.render(400);
    expect(restarts(log)).toBe(1);
  });

  it('ends as abandoned when the renderer is let go while it yields, not as a failed frame', async () => {
    const { steps, state } = world();
    state.disposedAfter = 50;
    const run = new FrameRun(steps);
    await expect(run.render(500, { yielding: true })).rejects.toBeInstanceOf(Abandoned);
    // And a render asked of it afterwards ends the same way.
    await expect(run.render(501)).rejects.toBeInstanceOf(Abandoned);
  });
});

describe('a frame that fails', () => {
  it('leaves the playbacks nowhere exact: a failed frame that is only gone through is not counted as gone through', async () => {
    const { steps, log, fails } = world();
    const run = new FrameRun(steps);
    await run.render(300);
    fails.advanceAt = 350;
    await expect(run.render(400)).rejects.toThrow('the frame went wrong');
    fails.advanceAt = -1;
    log.length = 0;
    // The frame 350 was not gone through (it failed half way): going on from 350 as if it was
    // would be wrong, and so is trusting the frames before it.
    await run.render(400);
    expect(restarts(log)).toBe(1);
  });

  it('leaves the playbacks nowhere exact when the draw itself fails', async () => {
    const { steps, log } = world();
    const draw = steps.draw;
    const run = new FrameRun({
      ...steps,
      draw: async (frame, wait) => {
        if (frame === 400) throw new Error('no picture');
        await draw(frame, wait);
      },
    });
    await run.render(300);
    await expect(run.render(400)).rejects.toThrow('no picture');
    log.length = 0;
    await run.render(450);
    expect(restarts(log)).toBe(1);
  });
});
