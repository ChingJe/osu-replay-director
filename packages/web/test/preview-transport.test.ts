import { describe, expect, it, vi } from 'vitest';
import type { PreviewSound } from '../src/studio/preview/preview-audio.ts';
import type { MixLoop } from '../src/studio/preview/preview-mix.ts';
import {
  PreviewTransport,
  PROGRESS_SHOW_MS,
  REPLAN_MS,
  SCRUB_GAP_MS,
  SETTLE_MS,
  SPLICE_LEAD_MS,
  frameIndexAt,
} from '../src/studio/preview/preview-transport.ts';
import type { DrawHow, DrawOutcome } from '../src/studio/preview/preview-transport.ts';
import { SeekGate } from '../src/studio/preview/seek-gate.ts';
import { nextTurn } from '../../../test-support/timing.ts';

const FRAME_MS = 1000 / 60;
const DURATION = 20_000;

/** Lets the callbacks of settled promises run. */
const settle = (): Promise<void> => nextTurn();

/** A sound whose clock the test moves. */
function fakeSound() {
  const gate = new SeekGate();
  const sound = {
    ms: null as number | null,
    /** The mixing the sound reports are of; null: the latest one begun. */
    reportsOf: null as number | null,
    latest: 0,
    drained: false,
    starved: false,
    playing: false,
    volume: 1,
    added: 0,
    begun: [] as { gen: number }[],
    addAssets: () => void sound.added++,
    addWindows: () => {},
    forgetSound: () => {},
    begin: (start: { gen: number; mode?: string }) => {
      sound.begun.push(start);
      sound.latest = start.gen;
      gate.began(start.gen, start.mode === 'seek');
    },
    events: [] as string[],
    discard: () => {
      sound.events.push('discard');
      gate.moved();
    },
    setPlaying: (playing: boolean) => {
      sound.events.push(playing ? 'play' : 'pause');
      sound.playing = playing;
    },
    setVolume: (volume: number) => {
      sound.volume = volume;
    },
    videoMs: () =>
      sound.ms !== null && gate.accepts(sound.reportsOf ?? sound.latest) ? sound.ms : null,
    dispose: () => {},
  };
  return sound;
}

/**
 * A picture that takes `cost.ms` of the clock to draw a frame (the test moves the clock, and the
 * draw is over once the time has passed), and records what it was asked.
 */
function fakePicture(clock: { t: number }, cost = { ms: 0 }) {
  const drawn: { index: number; how: DrawHow; at: number }[] = [];
  const waiting: { until: number; done: () => void }[] = [];
  const approximate = { on: false };
  /** Whether a quick draw comes out as the video's own frame (one renderer, from the exact place). */
  const sameQuick = { on: false };
  return {
    sameQuick,
    drawn,
    cost,
    /** Whether the exact picture cannot be made: a full draw comes out the quick way. */
    approximate,
    draw(index: number, how: DrawHow): Promise<DrawOutcome | undefined> {
      drawn.push({ index, how, at: clock.t });
      if (approximate.on && how.full) return Promise.resolve('approximate');
      if (sameQuick.on && how.quick) return Promise.resolve('exact');
      if (!(cost.ms > 0)) return Promise.resolve(undefined);
      return new Promise((done) =>
        waiting.push({ until: clock.t + cost.ms, done: () => done(undefined) }),
      );
    },
    /** Ends the draws the clock has passed the end of. */
    release(): void {
      for (const entry of [...waiting]) {
        if (entry.until > clock.t) continue;
        waiting.splice(waiting.indexOf(entry), 1);
        entry.done();
      }
    },
  };
}

function setUp(options: { sound?: boolean } = {}) {
  /** Whether the sound's loudness gain is known. */
  const gain = { known: true };
  const clock = { t: 1000 };
  const sound = options.sound === false ? null : fakeSound();
  const picture = fakePicture(clock);
  const begun: { ms: number; mode: string; loop: MixLoop | null }[] = [];
  let changes = 0;
  const failures: unknown[] = [];
  const mixFails = { on: false };
  /** The mixings held (not over until the test fails them). */
  const held = {
    on: false,
    fail: [] as ((error: Error) => void)[],
    release: [] as (() => void)[],
  };
  let gen = 0;
  const transport = new PreviewTransport({
    picture,
    mixing: {
      begin: async (ms, mode, loop) => {
        if (mixFails.on) throw new Error('no mix');
        const mine = ++gen;
        if (held.on) {
          await new Promise<void>((resolve, fail) => {
            held.fail.push(fail);
            held.release.push(resolve);
          });
        }
        begun.push({ ms, mode, loop });
        // The sound's clock waits for the new place after a move, as the real one does.
        if (mode === 'seek' && sound !== null) sound.ms = null;
        sound?.begin({ gen: mine, mode } as { gen: number });
      },
    },
    sound: sound as PreviewSound | null,
    gainKnown: () => gain.known,
    now: () => clock.t,
    duration: () => DURATION,
    frameMs: () => FRAME_MS,
    changed: () => void changes++,
    soundFailed: (error) => void failures.push(error),
    drawFailed: () => {},
  });
  /** One animation frame `ms` after the last, then the draw it started. */
  const frame = async (ms = FRAME_MS): Promise<void> => {
    clock.t += ms;
    picture.release();
    await settle();
    transport.tick();
    await settle();
  };
  return {
    transport,
    clock,
    sound,
    picture,
    begun,
    frame,
    failures,
    mixFails,
    held,
    gain,
    changes: () => changes,
  };
}

describe('the frame at a time', () => {
  it('is the frame whose time has come, and the last frame at the end', () => {
    expect(frameIndexAt(0, FRAME_MS, DURATION)).toBe(0);
    expect(frameIndexAt(FRAME_MS * 5, FRAME_MS, DURATION)).toBe(5);
    expect(frameIndexAt(FRAME_MS * 5 - 0.01, FRAME_MS, DURATION)).toBe(4);
    expect(frameIndexAt(DURATION, FRAME_MS, DURATION)).toBe(1199);
    expect(frameIndexAt(-5, FRAME_MS, DURATION)).toBe(0);
  });
});

describe('the preview transport', () => {
  it('draws the frame at the position when paused: a moved-to frame quickly, then exactly once it stands still', async () => {
    const { transport, picture, frame } = setUp();
    transport.seek(2000);
    await frame();
    expect(picture.drawn.map((entry) => [entry.index, entry.how.jump, entry.how.quick])).toEqual([
      [120, 'restart', true],
    ]);
    expect(transport.exact).toBe(false);
    await frame(SETTLE_MS);
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'restart', quick: false });
    expect(transport.exact).toBe(true);
    // Nothing more is drawn while nothing changes.
    await frame();
    await frame();
    expect(picture.drawn).toHaveLength(2);
  });

  it('draws a jump on its own exactly as soon as its quick draw is done, but waits for a drag to stand still', async () => {
    const { transport, picture, frame } = setUp();
    // A jump (a click): no settle wait after the quick draw.
    transport.seek(2000);
    await frame();
    expect(picture.drawn.map((entry) => entry.how.quick)).toEqual([true]);
    await frame();
    expect(picture.drawn.map((entry) => entry.how.quick)).toEqual([true, false]);
    expect(transport.exact).toBe(true);
    // The steps of a drag come closer than the gap: each waits for the settle time, so that the
    // exact draw (which each next step would abandon) is not started between them.
    await frame(SCRUB_GAP_MS);
    transport.seek(4000);
    await frame();
    transport.seek(4500);
    await frame();
    await frame();
    await frame();
    expect(picture.drawn.slice(2).map((entry) => entry.how.quick)).toEqual([true, true]);
    await frame(SETTLE_MS);
    expect(picture.drawn.at(-1)!.how.quick).toBe(false);
    expect(transport.exact).toBe(true);
    // After the gap a move is a jump on its own again.
    await frame(SCRUB_GAP_MS);
    transport.seek(6000);
    await frame();
    await frame();
    expect(picture.drawn.at(-1)!.how.quick).toBe(false);
    // A pause or an edit settles for the full time, whatever the move before was.
    transport.invalidate();
    await frame();
    expect(picture.drawn.at(-1)!.how.quick).toBe(true);
    await frame();
    expect(picture.drawn.at(-1)!.how.quick).toBe(true);
    await frame(SETTLE_MS);
    expect(picture.drawn.at(-1)!.how.quick).toBe(false);
  });

  it('is not exact once it is moved, even to the frame on show: that frame is about to be drawn again', async () => {
    const { transport, picture, frame } = setUp();
    transport.seek(2000);
    await frame();
    await frame(SETTLE_MS);
    expect(transport.exact).toBe(true);
    // Before the next frame of the clock the picture on show is still the exact one, but the move
    // draws it quickly first: a reader that takes the picture now must not be told it is the export's.
    transport.seek(2000);
    expect(transport.exact).toBe(false);
    await frame();
    expect(transport.exact).toBe(false);
    await frame(SETTLE_MS);
    expect(transport.exact).toBe(true);
    expect(picture.drawn.map((entry) => entry.how.quick)).toEqual([true, false, true, false]);
  });

  it('is not exact once what it shows changed, until the next frame has drawn it again', async () => {
    const { transport, picture, frame } = setUp();
    transport.seek(2000);
    await frame();
    await frame(SETTLE_MS);
    expect(transport.exact).toBe(true);
    // The change is not drawn before the next frame of the clock: the picture on show is the old one.
    transport.invalidate();
    expect(transport.exact).toBe(false);
    await frame();
    expect(transport.exact).toBe(false);
    await frame(SETTLE_MS);
    expect(transport.exact).toBe(true);
    expect(picture.drawn.map((entry) => entry.how.quick)).toEqual([true, false, true, false]);
  });

  it("does not draw a frame again that its quick draw already made the video's own", async () => {
    const { transport, picture, frame } = setUp();
    picture.sameQuick.on = true;
    transport.seek(2000);
    await frame();
    expect(picture.drawn).toHaveLength(1);
    expect(transport.exact).toBe(true);
    // Standing still does not draw it exactly again.
    await frame(SETTLE_MS);
    await frame();
    expect(picture.drawn).toHaveLength(1);
    // The next frame, stepped to from it, goes on from it.
    transport.seek(2000 + FRAME_MS);
    await frame();
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'follow', full: true });
  });

  it('draws a still frame as the export does, and what plays quickly, starting over between them', async () => {
    const { transport, sound, picture, frame } = setUp();
    transport.seek(2000);
    await frame();
    await frame(SETTLE_MS);
    expect(picture.drawn.map((entry) => entry.how.full)).toEqual([false, true]);
    // The next frame, stepped to from the exact one, is the export's kind too.
    transport.seek(2000 + FRAME_MS);
    await frame();
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'follow', full: true });
    // Playing draws the quick kind, from a start of its own (the playbacks of the other kind are elsewhere).
    transport.play();
    sound!.ms = 2200;
    await frame(100);
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'restart', quick: true, full: false });
    sound!.ms = 2300;
    await frame(100);
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'follow', full: false });
    // Pausing and standing still draws the exact one again.
    transport.pause();
    await frame();
    await frame(SETTLE_MS);
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'restart', quick: false, full: true });
  });

  it('does not call a frame exact that could only be drawn the quick way, and does not retry it while it stands', async () => {
    const { transport, picture, frame } = setUp();
    picture.approximate.on = true;
    transport.seek(2000);
    await frame();
    await frame(SETTLE_MS);
    expect(picture.drawn.at(-1)!.how.full).toBe(true);
    expect(transport.exact).toBe(false);
    const drawn = picture.drawn.length;
    await frame(SETTLE_MS);
    await frame(SETTLE_MS);
    expect(picture.drawn).toHaveLength(drawn);
    // A change draws it again, and the exact picture is tried again.
    picture.approximate.on = false;
    transport.invalidate();
    await frame();
    await frame(SETTLE_MS);
    expect(transport.exact).toBe(true);
  });

  it('says how far an exact draw is once it has taken a while, and stops saying when it is over', async () => {
    const { transport, picture, clock, frame } = setUp();
    picture.cost.ms = 2000;
    transport.seek(2000);
    await frame();
    clock.t += 2000;
    picture.release();
    await settle();
    // The quick draw is over; the exact one starts once the frame has stood still.
    await frame(SETTLE_MS);
    const exact = picture.drawn.at(-1)!.how;
    expect(exact.quick).toBe(false);
    expect(transport.exactProgress).toBeNull();
    exact.progress(0.4);
    // A short wait is not worth a word.
    expect(transport.exactProgress).toBeNull();
    clock.t += PROGRESS_SHOW_MS;
    expect(transport.exactProgress).toBe(0.4);
    exact.progress(0.7);
    expect(transport.exactProgress).toBe(0.7);
    clock.t += 2000;
    picture.release();
    await settle();
    expect(transport.exactProgress).toBeNull();
    expect(transport.exact).toBe(true);
  });

  it('has no progress to say for a quick draw, or for an exact one the user moved on from', async () => {
    const { transport, picture, clock, frame } = setUp();
    picture.cost.ms = 100_000;
    transport.seek(2000);
    await frame();
    expect(picture.drawn.at(-1)!.how.quick).toBe(true);
    clock.t += PROGRESS_SHOW_MS * 2;
    expect(transport.exactProgress).toBeNull();
    // The quick draw is over, the exact one under way, and then the user moves.
    clock.t += 100_000;
    picture.release();
    await settle();
    await frame(SETTLE_MS);
    clock.t += PROGRESS_SHOW_MS;
    expect(transport.exactProgress).toBe(0);
    transport.seek(4000);
    clock.t += 100_000;
    picture.release();
    await settle();
    expect(transport.exactProgress).toBeNull();
  });

  it('gives up an exact draw when the user moves on, and a quick one when moved again', async () => {
    const { transport, picture, frame } = setUp();
    transport.seek(2000);
    await frame();
    await frame(SETTLE_MS);
    const exact = picture.drawn.at(-1)!.how;
    expect(exact.abandon()).toBe(false);
    transport.seek(3000);
    expect(exact.abandon()).toBe(true);
    await frame();
    const quick = picture.drawn.at(-1)!.how;
    expect(quick.abandon()).toBe(false);
    transport.seek(4000);
    expect(quick.abandon()).toBe(true);
  });

  it('steps to the next frame without starting over when the frame before is exact, and starts over otherwise', async () => {
    const { transport, picture, frame } = setUp();
    transport.seek(2000);
    await frame();
    await frame(SETTLE_MS);
    transport.seek(2000 + FRAME_MS);
    await frame();
    expect(picture.drawn.at(-1)).toMatchObject({ index: 121 });
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'follow', quick: true });
    // Going on from an exact frame keeps it exact: the next step goes on again.
    transport.seek(2000 + FRAME_MS * 2);
    await frame();
    expect(picture.drawn.at(-1)!.how.jump).toBe('follow');
    // Back a frame, or anywhere else, starts over.
    transport.seek(2000);
    await frame();
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'restart', quick: true });
  });

  it('does not start the sound until its loudness gain is known, then plays from where the playhead is', async () => {
    const { transport, sound, begun, gain, frame } = setUp();
    gain.known = false;
    transport.seek(5000);
    transport.play();
    // Asked for: it shows as playing, but nothing is mixed, nothing sounds and the clock stays.
    expect(transport.playing).toBe(true);
    expect(transport.waitingForGain).toBe(true);
    await frame(500);
    await frame(500);
    expect(begun).toEqual([]);
    expect(sound!.events).not.toContain('play');
    expect(sound!.playing).toBe(false);
    expect(transport.time).toBe(5000);
    // A move while it waits moves where it will play from.
    transport.seek(7000);
    await frame();
    expect(begun).toEqual([]);
    // The gain is known: the sound starts by itself, from the playhead, with nothing before.
    gain.known = true;
    await frame();
    expect(transport.waitingForGain).toBe(false);
    expect(begun.map((entry) => [entry.ms, entry.mode])).toEqual([[7000, 'seek']]);
    expect(sound!.events.slice(-2)).toEqual(['discard', 'play']);
    expect(sound!.playing).toBe(true);
  });

  it('cancels a play that waits for the gain when paused, and starts nothing after', async () => {
    const { transport, sound, begun, gain, frame } = setUp();
    gain.known = false;
    transport.play();
    await frame();
    transport.pause();
    expect(transport.playing).toBe(false);
    expect(transport.waitingForGain).toBe(false);
    gain.known = true;
    await frame();
    await frame();
    expect(begun).toEqual([]);
    expect(sound!.playing).toBe(false);
  });

  it('draws the frame at the position while it waits for the gain, as a paused preview does', async () => {
    const { transport, picture, gain, frame } = setUp();
    gain.known = false;
    transport.seek(2000);
    transport.play();
    await frame();
    await frame(SETTLE_MS);
    expect(picture.drawn.map((entry) => entry.index)).toEqual([120, 120]);
    expect(picture.drawn.at(-1)!.how).toMatchObject({ quick: false, full: true });
  });

  it('plays at once when the gain is known, and without a sound there is nothing to wait for', async () => {
    const a = setUp();
    a.transport.play();
    await a.frame();
    expect(a.begun).toHaveLength(1);
    const b = setUp({ sound: false });
    b.gain.known = false;
    b.transport.play();
    expect(b.transport.waitingForGain).toBe(false);
  });

  it('plays on the sound’s clock: each frame is the one the sound is at', async () => {
    const { transport, sound, picture, begun, frame } = setUp();
    transport.seek(1000);
    transport.play();
    expect(sound!.playing).toBe(true);
    expect(begun).toEqual([{ ms: 1000, mode: 'seek', loop: null }]);
    // The sound has not started: the picture waits at the position.
    await frame();
    await frame();
    expect(transport.time).toBe(1000);
    sound!.ms = 1000;
    await frame();
    sound!.ms = 1000 + FRAME_MS;
    await frame();
    sound!.ms = 1000 + FRAME_MS * 2;
    await frame();
    const follows = picture.drawn.filter((entry) => entry.how.jump === 'follow');
    expect(follows.map((entry) => entry.index)).toEqual([61, 62]);
    expect(transport.time).toBeCloseTo(1000 + FRAME_MS * 2, 6);
    expect(transport.dropped).toBe(0);
  });

  it('does not step the picture back when a report of the sound lands behind the clock', async () => {
    const { transport, sound, picture, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    // The clock reached the next frame, then a report put the sound a few milliseconds behind it.
    sound!.ms = 1000 + FRAME_MS * 1.2;
    await frame();
    sound!.ms = 1000 + FRAME_MS * 0.8;
    await frame();
    expect(transport.time).toBeCloseTo(1000 + FRAME_MS * 1.2, 6);
    sound!.ms = 1000 + FRAME_MS * 2.2;
    await frame();
    expect(transport.time).toBeCloseTo(1000 + FRAME_MS * 2.2, 6);
    const indexes = picture.drawn
      .filter((entry) => entry.how.jump === 'follow')
      .map((e) => e.index);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it('drops frames when the picture is slow, and the clock does not wait for it', async () => {
    const { transport, sound, picture, clock, begun, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    picture.cost.ms = 100;
    // Every frame costs 100 ms to draw: of the 12 frames passing meanwhile, a few are drawn.
    const at = clock.t;
    for (let i = 0; i < 12; i++) {
      sound!.ms = 1000 + (clock.t - at) + FRAME_MS;
      await frame(FRAME_MS);
    }
    const follows = picture.drawn.filter((entry) => entry.how.jump === 'follow');
    expect(follows.length).toBeGreaterThan(0);
    expect(follows.length).toBeLessThan(6);
    // Frames were drawn and others skipped, none behind.
    // The clock is the sound's, whatever the picture took.
    expect(transport.time).toBe(sound!.ms);
    expect(transport.dropped).toBeGreaterThan(0);
    // Drawn indices skip ahead; none goes back; the sound was never asked to begin again.
    const indices = follows.map((entry) => entry.index);
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
    expect(begun).toHaveLength(1);
    expect(sound!.playing).toBe(true);
  });

  it('counts dropped frames over the last second only', async () => {
    const { transport, sound, clock, picture, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    // The frames that follow one another are drawn; the first after a move starts the draw over.
    sound!.ms = 1000 + 16;
    await frame();
    picture.cost.ms = 80;
    for (let i = 2; i < 8; i++) {
      sound!.ms = 1000 + i * 100;
      await frame(100);
    }
    expect(transport.dropped).toBeGreaterThan(0);
    picture.cost.ms = 0;
    clock.t += 2000;
    expect(transport.dropped).toBe(0);
  });

  it('drops the sound held from before the playhead was moved while paused, before playing', async () => {
    const { transport, sound } = setUp();
    transport.seek(1000);
    transport.seek(9000);
    transport.play();
    expect(sound!.events).toEqual(['discard', 'play']);
  });

  it('goes on without the sound, on the real clock, when the mix fails, and says so once', async () => {
    const { transport, sound, failures, mixFails, clock, frame } = setUp();
    mixFails.on = true;
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame(300);
    await frame(300);
    expect(failures).toHaveLength(1);
    expect(sound!.playing).toBe(false);
    // The sound's clock is ignored: the video moves with real time.
    sound!.ms = 1000;
    await frame(500);
    expect(transport.time).toBeGreaterThan(1500);
    expect(clock.t).toBeGreaterThan(0);
  });

  it('keeps the sound when a mixing given up for a newer one fails', async () => {
    const { transport, sound, failures, held, frame } = setUp();
    held.on = true;
    transport.seek(1000);
    transport.play();
    held.on = false;
    // The playhead is moved: a newer mixing begins, and the held one fails afterwards.
    transport.seek(5000);
    await settle();
    for (const fail of held.fail) fail(new Error('given up'));
    await settle();
    sound!.ms = 5000;
    await frame();
    expect(failures).toHaveLength(0);
    expect(sound!.playing).toBe(true);
  });

  it('keeps the place it was moved to while the mixing that answers is made, whatever the old sound reports', async () => {
    const { transport, sound, held, frame } = setUp();
    transport.seek(1000);
    transport.play();
    await settle();
    sound!.ms = 1000;
    await frame();
    held.on = true;
    transport.seek(15_000);
    // The sound of the old place goes on reporting (a report was on its way when it was cleared).
    sound!.reportsOf = 0;
    sound!.ms = 3000;
    for (let i = 0; i < 5; i++) {
      await frame(100);
      expect(transport.time).toBe(15_000);
      expect(transport.playing).toBe(true);
    }
    // Pausing now stops at the place, not at what the old sound said.
    transport.pause();
    expect(transport.time).toBe(15_000);
    transport.play();
    for (const release of held.release) release();
    await settle();
    sound!.reportsOf = null;
    sound!.ms = 15_100;
    await frame();
    expect(transport.time).toBe(15_100);
  });

  it('plays from the place it was put at after a pause, when the old sound still reports', async () => {
    const { transport, sound, held, frame } = setUp();
    transport.seek(1000);
    transport.play();
    await settle();
    sound!.ms = 1000;
    await frame();
    transport.pause();
    held.on = true;
    transport.seek(16_000);
    transport.play();
    sound!.reportsOf = 0;
    sound!.ms = 1500;
    await frame(100);
    await frame(100);
    expect(transport.time).toBe(16_000);
  });

  it('stops at once when moved to the end of the video while playing', async () => {
    const { transport, sound, frame } = setUp();
    transport.play();
    await settle();
    sound!.ms = 100;
    await frame();
    transport.seek(DURATION);
    expect(transport.playing).toBe(false);
    expect(transport.time).toBe(DURATION);
    await frame();
    expect(transport.time).toBe(DURATION);
  });

  it('turns a loop on the real clock when there is no sound', async () => {
    const { transport, frame } = setUp({ sound: false });
    transport.setLoop({ in: 2000, out: 3000 });
    transport.seek(2500);
    transport.play();
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      await frame(50);
      seen.push(transport.time);
    }
    expect(Math.max(...seen)).toBeLessThanOrEqual(3000);
    expect(seen.some((time, i) => i > 0 && time < seen[i - 1]! - 500)).toBe(true);
  });

  it('starts the picture over when the playhead is moved while playing, and mixes the sound again from there', async () => {
    const { transport, sound, picture, begun, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    transport.seek(9000);
    expect(begun.at(-1)).toEqual({ ms: 9000, mode: 'seek', loop: null });
    // The sound has not reached the new place: the position stands in for it.
    await frame();
    expect(picture.drawn.at(-1)).toMatchObject({ index: 540 });
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'restart', quick: true });
  });

  it('mixes the sound again a moment after an edit, from just ahead of the clock', async () => {
    const { transport, sound, begun, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    transport.edited();
    await frame(REPLAN_MS - 20);
    expect(begun).toHaveLength(1);
    sound!.ms = 1150;
    await frame(40);
    expect(begun).toHaveLength(2);
    expect(begun[1]).toEqual({ ms: 1150 + SPLICE_LEAD_MS, mode: 'splice', loop: null });
    // Paused, an edit mixes nothing.
    transport.pause();
    transport.edited();
    await frame(REPLAN_MS * 2);
    expect(begun).toHaveLength(2);
  });

  it('stops at the end when a seek to the very end is made inside a loop', async () => {
    const { transport, sound, begun, frame } = setUp();
    transport.setLoop({ in: 2000, out: 4000 });
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    begun.length = 0;
    transport.seek(DURATION);
    // No mixing is asked for, so none can leave the clock waiting for a sound that never begins.
    expect(begun).toEqual([]);
    expect(transport.playing).toBe(false);
    expect(sound!.events.slice(-2)).toEqual(['discard', 'pause']);
  });

  it('holds an edit’s splice back while the move of the sound is unanswered', async () => {
    const { transport, sound, begun, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    transport.seek(5000);
    transport.edited();
    await frame(REPLAN_MS + 20);
    // The seek's mixing is on its way; a splice now would begin into the cleared stream.
    expect(begun.map((entry) => entry.mode)).toEqual(['seek', 'seek']);
    sound!.ms = 5000;
    await frame(40);
    expect(begun.at(-1)).toMatchObject({ mode: 'splice' });
    expect(begun.at(-1)!.ms).toBeGreaterThanOrEqual(5000);
  });

  it('follows a loop’s turn: the picture starts over where the sound went back to', async () => {
    const { transport, sound, picture, begun, frame } = setUp();
    const loop = { in: 2000, out: 4000 };
    transport.setLoop(loop);
    transport.seek(3000);
    transport.play();
    expect(begun[0]).toEqual({ ms: 3000, mode: 'seek', loop });
    sound!.ms = 3500;
    await frame();
    sound!.ms = 3990;
    await frame();
    // The sound turned at the loop's end.
    sound!.ms = 2010;
    await frame();
    expect(transport.playing).toBe(true);
    expect(picture.drawn.at(-1)).toMatchObject({ index: Math.floor(2010 / FRAME_MS) });
    expect(picture.drawn.at(-1)!.how).toMatchObject({ jump: 'restart', quick: true });
  });

  it('mixes again with the new loop when the loop changes while playing', async () => {
    const { transport, sound, begun, frame } = setUp();
    transport.seek(1000);
    transport.play();
    sound!.ms = 1000;
    await frame();
    transport.setLoop({ in: 500, out: 3000 });
    await frame(REPLAN_MS + 10);
    expect(begun.at(-1)).toMatchObject({ mode: 'splice', loop: { in: 500, out: 3000 } });
  });

  it('stops at the end of the video, and plays on from the start when played again', async () => {
    const { transport, sound, begun, frame } = setUp();
    transport.seek(DURATION - 500);
    transport.play();
    sound!.ms = DURATION - 100;
    await frame();
    expect(transport.playing).toBe(true);
    sound!.drained = true;
    sound!.ms = DURATION;
    await frame();
    expect(transport.playing).toBe(false);
    expect(sound!.playing).toBe(false);
    expect(transport.time).toBe(DURATION);
    transport.play();
    expect(begun.at(-1)).toEqual({ ms: 0, mode: 'seek', loop: null });
    expect(transport.playing).toBe(true);
  });

  it('runs on the real clock when there is no sound', async () => {
    const { transport, picture, clock, frame } = setUp({ sound: false });
    transport.seek(1000);
    transport.play();
    clock.t += 500;
    await frame(0);
    expect(transport.time).toBeCloseTo(1500, 6);
    await frame(300);
    expect(transport.time).toBeCloseTo(1800, 6);
    expect(picture.drawn.at(-1)!.index).toBe(frameIndexAt(1800, FRAME_MS, DURATION));
  });

  it('keeps going, and asks again, when a frame could not be drawn', async () => {
    const { transport, clock, frame } = setUp();
    let fail = true;
    const errors: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      const failing = new PreviewTransport({
        picture: {
          draw: async () => {
            if (fail) throw new Error('lost context');
          },
        },
        mixing: { begin: async () => {} },
        sound: null,
        now: () => clock.t,
        duration: () => DURATION,
        frameMs: () => FRAME_MS,
        changed: () => {},
        soundFailed: () => {},
        drawFailed: () => {},
      });
      failing.seek(1000);
      failing.tick();
      await settle();
      failing.tick();
      await settle();
      // One report, not one a frame.
      expect(errors).toHaveLength(1);
      fail = false;
      failing.seek(1100);
      failing.tick();
      await settle();
      expect(failing.frame).toBe(Math.floor(1100 / FRAME_MS));
    } finally {
      console.error = original;
    }
    void transport;
    void frame;
  });

  it('does not report a frame that failed because the preview was let go while it was drawn', async () => {
    const clock = { t: 1000 };
    let fail: (error: Error) => void = () => {};
    const failures: string[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const transport = new PreviewTransport({
      picture: {
        draw: () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      },
      mixing: { begin: async () => {} },
      sound: null,
      now: () => clock.t,
      duration: () => DURATION,
      frameMs: () => FRAME_MS,
      changed: () => {},
      soundFailed: () => {},
      drawFailed: () => void failures.push('drawFailed'),
    });
    transport.seek(1000);
    transport.tick();
    transport.dispose();
    fail(new Error('The compositor was disposed.'));
    await settle();
    expect(failures).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
