/**
 * The player's controller without its DOM: the commands, dragging the timeline, swapping in
 * Auto's new session and the frame loop, against a fake session and a fake clock.
 */
import { describe, expect, it } from 'vitest';
import type { GameFrame } from '@ord/core';
import { IDLE_AFTER_MS, PlaybackController } from '../src/play/playback-controller.ts';
import type {
  ControlledPlayback,
  ControlledRenderer,
  FrameScheduler,
} from '../src/play/playback-controller.ts';
import type { ControlledSession, TransportClock } from '../src/playback/transport.ts';
import type { SessionStatus } from '../src/playback/session.ts';

/** A session that notes what it is asked to do; its time only moves when told to. */
class FakeSession implements ControlledSession {
  status: SessionStatus = 'idle';
  time = 0;
  readonly calls: string[] = [];
  renderer: unknown = null;
  speed = 1;

  get playing(): boolean {
    return this.status === 'running';
  }

  pause(options?: { keepSounds?: boolean }): boolean {
    this.calls.push(options?.keepSounds === true ? 'pause keep' : 'pause');
    const was = this.playing;
    if (was) this.status = 'paused';
    return was;
  }
  start(time: number): void {
    this.calls.push(`start ${time}`);
    this.time = time;
    this.status = 'running';
  }
  begin(): void {
    this.calls.push('begin');
    this.status = 'running';
  }
  resume(): void {
    this.calls.push('resume');
    this.status = 'running';
  }
  moveTo(time: number): void {
    this.calls.push(`moveTo ${time}`);
    this.time = time;
  }
  prepare(time: number): void {
    this.calls.push(`prepare ${time}`);
    this.time = time;
    if (this.status === 'running') this.status = 'paused';
  }
  latest = Number.POSITIVE_INFINITY;
  update(latest = Number.POSITIVE_INFINITY): void {
    this.latest = latest;
    this.calls.push('update');
  }
  stop(): void {
    this.calls.push('stop');
    this.status = 'paused';
  }
  setPlaybackSpeed(speed: number): void {
    this.speed = speed;
  }
  setRenderer(renderer: never): void {
    this.renderer = renderer;
  }
}

/** A clock and frame queue the test advances by hand. */
class FakeScheduler implements FrameScheduler {
  time = 0;
  private callback: (() => void) | null = null;
  request(callback: () => void): number {
    this.callback = callback;
    return 1;
  }
  cancel(): void {
    this.callback = null;
  }
  now(): number {
    return this.time;
  }
  /** Runs the next frame, `ms` later. */
  tick(ms = 16): void {
    this.time += ms;
    const callback = this.callback;
    this.callback = null;
    callback?.();
  }
  /** Takes the queued frame without running it (as a browser may still deliver it). */
  take(): (() => void) | null {
    const callback = this.callback;
    this.callback = null;
    return callback;
  }
  get pending(): boolean {
    return this.callback !== null;
  }
}

type FakeRenderer = ControlledRenderer & { name: string; hudShown: boolean };

function setUp(skipIntro = false, previewRate?: () => number) {
  const scheduler = new FakeScheduler();
  const toasts: string[] = [];
  let exits = 0;
  let musicReads = 0;
  const panel = {
    speed: 1,
    hudHidden: false,
    updates: [] as [number, boolean][],
    clocks: [] as (TransportClock | undefined)[],
    setSpeed(speed: number) {
      this.speed = speed;
    },
    setHudHidden(hidden: boolean) {
      this.hudHidden = hidden;
    },
    update(time: number, playing: boolean, clock?: TransportClock) {
      this.updates.push([time, playing]);
      this.clocks.push(clock);
    },
    /** Markers at 2000 and 5000 jump a second before them. */
    markerJump(time: number, direction: 1 | -1): number | null {
      const targets = [1000, 4000];
      return direction > 0
        ? (targets.find((target) => target > time) ?? null)
        : (targets.findLast((target) => target < time) ?? null);
    },
  };
  const renderer = {
    name: 'first',
    hudShown: true,
    render() {},
    reset() {},
    setHudShown(shown: boolean) {
      this.hudShown = shown;
    },
  };
  const autoSessions: FakeSession[] = [];
  const playback: ControlledPlayback<FakeSession, FakeRenderer> = {
    session: new FakeSession(),
    range: { start: -1000, end: 9000 },
    skipTarget: 3000,
    renderer,
    panel,
    autoSession: () => {
      const session = new FakeSession();
      autoSessions.push(session);
      return session;
    },
  };
  const controller = new PlaybackController<FakeSession, FakeRenderer>({
    music: {
      currentTime: () => {
        musicReads++;
        return 0;
      },
    },
    toast: (message) => toasts.push(message),
    exit: () => {
      exits++;
    },
    skipIntro: () => skipIntro,
    scheduler,
    ...(previewRate ? { previewRate } : {}),
  });
  return {
    controller,
    playback,
    panel,
    renderer,
    scheduler,
    toasts,
    autoSessions,
    exits: () => exits,
    musicReads: () => musicReads,
  };
}

describe('the playback controller', () => {
  it('does nothing before a playback is loaded', () => {
    const { controller, scheduler, musicReads } = setUp();
    controller.start();
    controller.playPause();
    controller.step({ type: 'jump', ms: 1000 });
    controller.scrubEnd();
    controller.playAutoFrames([]);
    scheduler.tick();
    // Frames without a playback only keep the clock's estimate going.
    expect(musicReads()).toBe(1);
    expect(controller.autoGenerations.count).toBe(0);
  });

  it('plays, pauses, resumes, and starts over at the end', () => {
    const { controller, playback } = setUp();
    controller.attach(playback);
    const session = playback.session;
    controller.playPause();
    expect(session.calls).toEqual(['begin']);
    controller.playPause();
    controller.playPause();
    expect(session.calls).toEqual(['begin', 'pause', 'resume']);
    controller.pause();
    session.time = 8999.5;
    controller.playPause();
    expect(session.calls.slice(-2)).toEqual(['pause', 'start -1000']);
  });

  it('plays from the start of the timeline when the intro is not skipped', () => {
    const { controller, playback } = setUp();
    controller.attach(playback);
    controller.playFromStart();
    expect(playback.session.calls).toEqual(['start -1000']);
  });

  it('skips the intro at the start and when it starts over, but not on a move back', () => {
    const { controller, playback } = setUp(true);
    controller.attach(playback);
    const session = playback.session;
    controller.playFromStart();
    expect(session.calls).toEqual(['start 3000']);
    // Moving into the intro by hand stays there.
    controller.seekTo(0);
    expect(session.time).toBe(0);
    controller.pause();
    session.time = 8999.5;
    controller.playPause();
    expect(session.calls.at(-1)).toBe('start 3000');
  });

  it('starts at the start of the timeline when there is no intro to skip', () => {
    const { controller, playback } = setUp(true);
    controller.attach({ ...playback, skipTarget: null });
    controller.playFromStart();
    // A skip target at or before the start leaves nothing to skip either.
    controller.attach({ ...playback, skipTarget: -1000 });
    controller.playFromStart();
    expect(playback.session.calls).toEqual(['start -1000', 'start -1000']);
  });

  it('jumps within the timeline, and steps frames only while paused', () => {
    const { controller, playback, toasts } = setUp();
    controller.attach(playback);
    const session = playback.session;
    controller.step({ type: 'jump', ms: -5000 });
    expect(session.time).toBe(-1000);
    session.status = 'running';
    controller.step({ type: 'frame', frames: 1 });
    expect(toasts).toEqual(['Pause first to step frames.']);
    expect(session.time).toBe(-1000);
  });

  it('keeps the speed and the hidden HUD, and applies them to the playback', () => {
    const { controller, playback, panel, renderer, toasts, exits } = setUp();
    controller.setSpeed(1.5);
    expect(controller.speed).toBe(1.5);
    controller.attach(playback);
    controller.run({ type: 'speed', speed: 0.5 });
    expect([playback.session.speed, panel.speed, toasts]).toEqual([0.5, 0.5, ['Speed 0.5×']]);
    controller.run({ type: 'toggleHud' });
    expect([controller.hudHidden, renderer.hudShown, panel.hudHidden]).toEqual([true, false, true]);
    controller.run({ type: 'back' });
    expect(exits()).toBe(1);
  });

  it('jumps to markers paused, and says when there is none that way', () => {
    const { controller, playback, toasts } = setUp();
    controller.attach(playback);
    const session = playback.session;
    session.status = 'running';
    controller.run({ type: 'marker', direction: 1 });
    expect(session.calls).toEqual(['pause', 'moveTo 1000']);
    expect(session.playing).toBe(false);
    controller.run({ type: 'marker', direction: 1 });
    controller.run({ type: 'marker', direction: 1 });
    expect(session.time).toBe(4000);
    expect(toasts).toEqual(['No marker after this point.']);
    controller.jumpToMarker(-1);
    expect(session.time).toBe(1000);
    controller.jumpToMarker(-1);
    expect(toasts.at(-1)).toBe('No marker before this point.');
    // A click on a marker: paused there, within the timeline.
    controller.seekTo(-5000);
    expect(session.time).toBe(-1000);
  });

  it('moves to the latest time of a drag once per frame, and resumes after it', () => {
    const { controller, playback, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    session.status = 'running';
    controller.scrubStart();
    controller.scrub(1000);
    controller.scrub(2000);
    scheduler.tick();
    expect(session.calls).toEqual(['pause', 'prepare 2000', 'update']);
    controller.scrub(3000);
    controller.scrubEnd();
    expect(session.calls.slice(-2)).toEqual(['prepare 3000', 'begin']);
    expect(session.playing).toBe(true);
  });

  it('goes back to where a drag began, playing or paused as it was', () => {
    const { controller, playback, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    session.time = 500;
    for (const status of ['running', 'paused'] as const) {
      session.status = status;
      controller.scrubStart();
      controller.scrub(4000);
      scheduler.tick();
      expect(session.time).toBe(4000);
      controller.scrub(5000);
      controller.scrubTakeBack();
      scheduler.tick();
      expect([session.time, session.status]).toEqual([500, status]);
      // The release that follows it.
      controller.scrubEnd();
      expect([session.time, session.status]).toEqual([500, status]);
    }
  });

  it('stops drawing once a paused picture has settled, until something wakes it', () => {
    const { controller, playback, scheduler, musicReads } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    scheduler.tick(16);
    expect(session.calls).toEqual(['update']);
    scheduler.tick(IDLE_AFTER_MS);
    expect(session.calls).toEqual(['update']);
    expect(musicReads()).toBe(1);
    controller.wake();
    scheduler.tick(16);
    expect(session.calls).toEqual(['update', 'update']);
    // Playing draws every frame, and the end of the timeline pauses.
    session.status = 'running';
    session.time = 9000;
    scheduler.tick(IDLE_AFTER_MS * 2);
    expect(session.calls.slice(-2)).toEqual(['update', 'pause']);
    expect(playback.panel).toMatchObject({ updates: expect.arrayContaining([[9000, false]]) });
  });

  it("swaps in a session of Auto's new frames where the playback was", () => {
    const { controller, playback, autoSessions, renderer } = setUp();
    controller.attach(playback);
    controller.setSpeed(2);
    const old = playback.session;
    old.status = 'running';
    old.time = 12_000;
    const frames: GameFrame[] = [];
    controller.playAutoFrames(frames);
    const session = autoSessions[0]!;
    expect(old.calls).toEqual(['stop']);
    expect(controller.current?.session).toBe(session);
    // The playback handed over is the controller's own: the caller's object is left alone.
    expect(playback.session).toBe(old);
    expect([session.renderer, session.speed]).toEqual([renderer, 2]);
    expect(session.calls).toEqual(['prepare 9000', 'begin']);
    expect(controller.autoGenerations).toEqual({ count: 1, frames });
  });

  it('draws on the next frame when a drag starts while paused and settled', () => {
    const { controller, playback, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    scheduler.tick(IDLE_AFTER_MS + 16);
    expect(session.calls).toEqual([]);
    // Nothing else wakes it: the move to the dragged time is drawn by itself.
    controller.scrubStart();
    controller.scrub(2500);
    scheduler.tick();
    expect(session.calls).toEqual(['prepare 2500', 'update']);
    // A paused drag after a playing one does not resume.
    session.status = 'running';
    controller.scrubStart();
    controller.scrubEnd();
    expect(session.calls.slice(-2)).toEqual(['pause', 'begin']);
    // An end without a new start (the same drag ending twice) does not resume again.
    session.status = 'paused';
    controller.scrubEnd();
    expect(session.status).toBe('paused');
    controller.scrubStart();
    controller.scrub(3000);
    controller.scrubEnd();
    expect(session.calls.at(-1)).toBe('prepare 3000');
    expect(session.status).toBe('paused');
  });

  it('keeps drawing for a while after the clock stops, then stops', () => {
    const { controller, playback, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    session.status = 'running';
    // Long after the last input, but playing.
    scheduler.tick(IDLE_AFTER_MS * 3);
    expect(session.calls).toEqual(['update']);
    session.status = 'paused';
    scheduler.tick(IDLE_AFTER_MS - 100);
    scheduler.tick(50);
    expect(session.calls).toEqual(['update', 'update', 'update']);
    scheduler.tick(IDLE_AFTER_MS);
    expect(session.calls).toHaveLength(3);
  });

  it("redraws Auto's new session while paused and settled", () => {
    const { controller, playback, scheduler, autoSessions } = setUp();
    controller.attach(playback);
    controller.start();
    scheduler.tick(IDLE_AFTER_MS + 16);
    controller.playAutoFrames([]);
    scheduler.tick();
    expect(autoSessions[0]!.calls).toEqual(['prepare 0', 'update']);
  });

  it('draws with a restored renderer, and wakes for it', () => {
    const { controller, playback, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    scheduler.tick(IDLE_AFTER_MS + 16);
    const restored = { ...playback.renderer, name: 'restored' };
    controller.replaceRenderer(restored);
    expect([controller.current?.renderer, session.renderer]).toEqual([restored, restored]);
    scheduler.tick();
    expect(session.calls).toEqual(['update']);
    // Auto's next session draws with it too.
    controller.playAutoFrames([]);
    expect(controller.current?.session.renderer).toBe(restored);
  });

  it('runs no frame after it is disposed', () => {
    const { controller, playback, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const pending = scheduler.take();
    controller.dispose();
    pending?.();
    expect(playback.session.calls).toEqual([]);
    expect(scheduler.pending).toBe(false);
  });

  it('ignores the speed shortcut while a delegate plays the video, and takes it again after', () => {
    const { controller, playback, panel } = setUp();
    controller.attach(playback);
    const delegate = {
      playing: () => false,
      beatmapTime: () => 0,
      playPause() {},
      pause() {},
      step() {},
      seekTo() {},
      jumpToMarker: () => false,
      scrubStart() {},
      scrub() {},
      scrubEnd() {},
      scrubTakeBack() {},
      frame: () => ({ time: 0, playing: false, clock: { time: 0, end: 0 } }),
    };
    controller.setDelegate(delegate);
    controller.run({ type: 'speed', speed: 2 });
    expect(panel.speed).toBe(1);
    controller.setDelegate(null);
    controller.run({ type: 'speed', speed: 2 });
    expect(panel.speed).toBe(2);
  });

  it('leaves the marker jump to the delegate (the studio’s own lane), and says when it finds none', () => {
    const { controller, playback, toasts } = setUp();
    controller.attach(playback);
    const jumps: number[] = [];
    controller.setDelegate({
      playing: () => false,
      beatmapTime: () => 0,
      playPause() {},
      pause() {},
      step() {},
      seekTo() {},
      jumpToMarker: (direction) => {
        jumps.push(direction);
        return direction > 0;
      },
      scrubStart() {},
      scrub() {},
      scrubEnd() {},
      scrubTakeBack() {},
      frame: () => ({ time: 0, playing: false, clock: { time: 0, end: 0 } }),
    });
    controller.run({ type: 'marker', direction: 1 });
    expect(jumps).toEqual([1]);
    expect(toasts).toEqual([]);
    controller.run({ type: 'marker', direction: -1 });
    expect(toasts).toEqual(['No marker before this point.']);
  });

  it('stops its loop when disposed', () => {
    const { controller, scheduler } = setUp();
    controller.start();
    expect(scheduler.pending).toBe(true);
    controller.dispose();
    expect(scheduler.pending).toBe(false);
  });
  it('hands the commands and the frame loop to a delegate until it is taken back', () => {
    const { controller, playback, panel, scheduler } = setUp();
    controller.attach(playback);
    controller.start();
    const session = playback.session;
    const calls: string[] = [];
    let playing = false;
    let time = 0;
    controller.setDelegate({
      playing: () => playing,
      beatmapTime: () => time,
      playPause: () => void calls.push('playPause'),
      pause: () => void calls.push('pause'),
      step: (action) => void calls.push(`step ${action.type}`),
      seekTo: (to) => void calls.push(`seekTo ${to}`),
      jumpToMarker: () => false,
      scrubStart: () => void calls.push('scrubStart'),
      scrub: (to) => void calls.push(`scrub ${to}`),
      scrubEnd: () => void calls.push('scrubEnd'),
      scrubTakeBack: () => void calls.push('scrubTakeBack'),
      frame: () => {
        time += 100;
        return { time, playing, clock: { time: time + 5000, end: 90_000 } };
      },
    });
    scheduler.tick();
    playing = true;
    scheduler.tick();
    // The controller did not update the session itself; the panel follows the delegate's time.
    expect(session.calls).toEqual([]);
    expect(panel.updates).toEqual([
      [100, false],
      [200, true],
    ]);
    // The transport's time text reads the video's clock the delegate gives, not the beatmap time.
    expect(panel.clocks).toEqual([
      { time: 5100, end: 90_000 },
      { time: 5200, end: 90_000 },
    ]);
    expect(controller.playing).toBe(true);

    controller.playPause();
    controller.step({ type: 'frame', frames: 1 });
    controller.seekTo(5000);
    controller.scrubStart();
    controller.scrub(6000);
    controller.scrubEnd();
    controller.scrubTakeBack();
    controller.pause();
    expect(calls).toEqual([
      'playPause',
      'step frame',
      'seekTo 5000',
      'scrubStart',
      'scrub 6000',
      'scrubEnd',
      'scrubTakeBack',
      'pause',
    ]);
    // None of it reached the session.
    expect(session.calls).toEqual([]);

    // Taken back, the commands act on the session again.
    controller.setDelegate(null);
    controller.playPause();
    expect(session.status).toBe('running');
    scheduler.tick();
    expect(session.calls).toContain('update');
  });
});

describe('a replay that failed', () => {
  const FAIL_AT = 4000;
  const EFFECT_MS = 1000;

  /** A failure effect of `EFFECT_MS` of the song and a renderer that note what they are asked to do. */
  function withFail(hasEffect = true) {
    const rig = setUp();
    const log: string[] = [];
    const look = { stage: {}, play: {} } as never;
    let overlay: unknown = null;
    Object.assign(rig.renderer, {
      stageLook: look,
      frameSize: { width: 1280, height: 720 },
      setOverlay(display: unknown) {
        overlay = display;
        log.push(display === null ? 'overlay off' : 'overlay on');
      },
    });
    const progress: number[] = [];
    Object.assign(rig.playback, {
      fail: {
        time: FAIL_AT,
        begin: () =>
          hasEffect
            ? {
                display: { name: 'effect' },
                progressAt: (time: number) => Math.min(1, (time - FAIL_AT) / EFFECT_MS),
                moveTo: (p: number) => {
                  progress.push(p);
                  return FAIL_AT + p;
                },
                draw() {},
                end: () => void log.push('effect destroyed'),
              }
            : null,
      },
    });
    rig.controller.attach(rig.playback);
    rig.controller.start();
    return { ...rig, log, progress, overlay: () => overlay };
  }

  it('shows the effect from the fail on by the song’s time, and pauses at its end', () => {
    const { controller, playback, scheduler, log, progress, overlay } = withFail();
    const session = playback.session as FakeSession;
    controller.playPause();
    session.time = FAIL_AT - 50;
    scheduler.tick();
    expect(session.latest).toBe(FAIL_AT);
    session.time = FAIL_AT;
    scheduler.tick();
    expect(overlay()).toEqual({ name: 'effect' });
    expect(progress.at(-1)).toBe(0);
    session.time = FAIL_AT + EFFECT_MS / 2;
    scheduler.tick();
    expect(progress.at(-1)).toBe(0.5);
    expect(session.latest).toBe(FAIL_AT + 0.5);
    expect(session.playing).toBe(true);
    // The preview speed is the user's throughout: the song slows by itself.
    expect(session.speed).toBe(1);
    session.time = FAIL_AT + EFFECT_MS;
    scheduler.tick();
    expect(progress.at(-1)).toBe(1);
    expect(session.playing).toBe(false);
    // The effect stays on the picture, drawn for as long as the picture is redrawn.
    expect(log).toEqual(['overlay on']);
    scheduler.tick();
    expect(progress.at(-1)).toBe(1);
  });

  it('stops at the fail, the HUD shown and the sounds playing on, when there is no effect', () => {
    const { controller, playback, scheduler, renderer, log } = withFail(false);
    const session = playback.session as FakeSession;
    controller.playPause();
    session.time = FAIL_AT + 10;
    scheduler.tick();
    expect(session.playing).toBe(false);
    expect(session.calls).toContain('pause keep');
    expect(session.latest).toBe(FAIL_AT);
    expect(renderer.hudShown).toBe(true);
    expect(log).toEqual([]);
    // Play starts over, as after an effect.
    controller.playPause();
    expect(session.calls.at(-1)).toBe('start -1000');
  });

  it('lets the sounds play on when the effect pauses the play at its end', () => {
    const { controller, playback, scheduler } = withFail();
    const session = playback.session as FakeSession;
    controller.playPause();
    session.time = FAIL_AT + 50;
    scheduler.tick();
    session.time = FAIL_AT + EFFECT_MS;
    scheduler.tick();
    expect(session.calls).toContain('pause keep');
    // The user's own pause is a plain one.
    session.calls.length = 0;
    controller.pause();
    expect(session.calls).toEqual(['pause']);
  });

  it('shows the playhead at the fail, not past it', () => {
    const { controller, playback, scheduler, panel } = withFail();
    const session = playback.session as FakeSession;
    controller.playPause();
    session.time = FAIL_AT + 50;
    scheduler.tick();
    session.time = FAIL_AT + EFFECT_MS;
    scheduler.tick();
    session.time = FAIL_AT + 700;
    scheduler.tick();
    expect(panel.updates.at(-1)![0]).toBe(FAIL_AT);
  });

  it('cannot be moved past the fail: a move, a drag and a step stop at it', () => {
    const { controller, playback } = withFail();
    const session = playback.session as FakeSession;
    controller.seekTo(8000);
    expect(session.calls.at(-1)).toBe(`moveTo ${FAIL_AT}`);
    controller.scrubStart();
    controller.scrub(7000);
    controller.scrubEnd();
    expect(session.calls.at(-1)).toBe(`prepare ${FAIL_AT}`);
    session.time = FAIL_AT - 100;
    controller.step({ type: 'jump', ms: 5000 });
    expect(session.calls.at(-1)).toBe(`moveTo ${FAIL_AT}`);
  });

  it('takes the effect off when the user moves, and play after the fail starts over', () => {
    const { controller, playback, scheduler, log } = withFail();
    const session = playback.session as FakeSession;
    controller.playPause();
    session.time = FAIL_AT + 50;
    scheduler.tick();
    session.time = FAIL_AT + EFFECT_MS;
    scheduler.tick();
    expect(session.playing).toBe(false);
    controller.seekTo(1000);
    expect(log).toEqual(['overlay on', 'overlay off', 'effect destroyed']);
    expect(session.calls.at(-1)).toBe('moveTo 1000');
    // At the fail again, stopped by the effect: play starts from the beginning.
    session.time = FAIL_AT + 600;
    controller.playPause();
    expect(session.calls.at(-1)).toBe('start -1000');
    expect(log.filter((entry) => entry === 'overlay on')).toHaveLength(1);
  });

  it('takes the effect off when paused, when the studio takes over and when it is let go', () => {
    for (const leave of ['pause', 'delegate', 'dispose'] as const) {
      const { controller, playback, scheduler, log } = withFail();
      const session = playback.session as FakeSession;
      controller.playPause();
      session.time = FAIL_AT + 50;
      scheduler.tick();
      expect(log, leave).toEqual(['overlay on']);
      if (leave === 'pause') controller.pause();
      else if (leave === 'delegate') {
        controller.setDelegate({
          playing: () => false,
          beatmapTime: () => 0,
          playPause() {},
          pause() {},
          step() {},
          seekTo() {},
          jumpToMarker: () => false,
          scrubStart() {},
          scrub() {},
          scrubEnd() {},
          scrubTakeBack() {},
          frame: () => ({ time: 0, playing: false, clock: { time: 0, end: 0 } }),
        });
      } else controller.dispose();
      expect(log, leave).toContain('effect destroyed');
    }
  });

  it('does nothing special for a play that did not fail', () => {
    const { controller, playback, scheduler, log } = withFail();
    delete (playback as { fail?: unknown }).fail;
    controller.attach(playback);
    const session = playback.session as FakeSession;
    controller.playPause();
    session.time = 8000;
    scheduler.tick();
    expect(log).toEqual([]);
    controller.seekTo(8500);
    expect(session.calls.at(-1)).toBe('moveTo 8500');
  });

  describe('at the preview frame rate', () => {
    /** Plays for `seconds` on a display that shows `hz` frames a second; how many pictures were drawn. */
    function drawnOn(hz: number, rate: () => number, seconds = 1, jitter = 0): number {
      const { controller, playback, scheduler } = setUp(false, rate);
      controller.attach(playback);
      controller.start();
      playback.session.status = 'running';
      const frames = Math.round(hz * seconds);
      for (let frame = 0; frame < frames; frame++) {
        // Real displays' frames are never exactly one interval apart.
        scheduler.tick(1000 / hz + (frame % 2 === 0 ? jitter : -jitter));
      }
      return playback.session.calls.filter((call) => call === 'update').length;
    }

    it('draws every frame when no rate is set', () => {
      const { controller, playback, scheduler } = setUp();
      controller.attach(playback);
      controller.start();
      playback.session.status = 'running';
      for (let frame = 0; frame < 144; frame++) scheduler.tick(1000 / 144);
      expect(playback.session.calls.filter((call) => call === 'update')).toHaveLength(144);
    });

    it('draws 60 pictures a second on a 144 Hz display', () => {
      const drawn = drawnOn(144, () => 60, 2);
      // 120 are due in two seconds; the first frame is drawn at once.
      expect(drawn).toBeGreaterThanOrEqual(120);
      expect(drawn).toBeLessThanOrEqual(121);
    });

    it('draws every frame of a 60 Hz display at 60, however unevenly they arrive', () => {
      expect(drawnOn(60, () => 60, 2, 1)).toBe(120);
    });

    it('draws every frame of a 60 Hz display at 60 with 4 ms of jitter', () => {
      expect(drawnOn(60, () => 60, 2, 4)).toBe(120);
    });

    it('draws every other frame of a 60 Hz display at 30', () => {
      // The first frame is due at once and the next two seconds hold 60 more.
      expect(drawnOn(60, () => 30, 2, 1)).toBe(61);
    });

    it('draws 30 pictures a second on a 240 Hz display', () => {
      const drawn = drawnOn(240, () => 30, 2);
      expect(drawn).toBeGreaterThanOrEqual(60);
      expect(drawn).toBeLessThanOrEqual(61);
    });

    it('cannot draw more than the display shows', () => {
      expect(drawnOn(60, () => 240, 1)).toBe(60);
    });

    it('does not draw the pictures it missed in a burst after a stall', () => {
      const { controller, playback, scheduler } = setUp(false, () => 60);
      controller.attach(playback);
      controller.start();
      playback.session.status = 'running';
      for (let frame = 0; frame < 10; frame++) scheduler.tick(1000 / 144);
      scheduler.tick(500);
      const before = playback.session.calls.length;
      // The frame after the stall draws, and the next draws wait their turn.
      for (let frame = 0; frame < 3; frame++) scheduler.tick(1000 / 144);
      expect(playback.session.calls.length - before).toBe(1);
    });

    it('reads the rate on every frame, so a change of the setting is followed', () => {
      let rate = 60;
      const { controller, playback, scheduler } = setUp(false, () => rate);
      controller.attach(playback);
      controller.start();
      playback.session.status = 'running';
      const drawn = () => playback.session.calls.filter((call) => call === 'update').length;
      for (let frame = 0; frame < 60; frame++) scheduler.tick(1000 / 60);
      expect(drawn()).toBe(60);
      rate = 30;
      for (let frame = 0; frame < 60; frame++) scheduler.tick(1000 / 60);
      expect(drawn()).toBe(90);
    });

    it('shows a drag of the timeline at once, whatever the rate', () => {
      const { controller, playback, scheduler } = setUp(false, () => 30);
      controller.attach(playback);
      controller.start();
      const session = playback.session;
      scheduler.tick(16);
      session.calls.length = 0;
      // Not due yet at 30 fps (the next picture is a third of a second after the first): only the
      // drag is shown, and an ordinary frame at this moment draws nothing.
      scheduler.tick(8);
      expect(session.calls).toEqual([]);
      controller.scrub(2000);
      scheduler.tick(4);
      expect(session.calls).toEqual(['prepare 2000', 'update']);
    });

    it('counts the pictures it draws', () => {
      const { controller, playback, scheduler } = setUp(false, () => 30);
      controller.attach(playback);
      controller.start();
      playback.session.status = 'running';
      for (let frame = 0; frame < 60; frame++) scheduler.tick(1000 / 60);
      expect(controller.framesDrawn).toBe(31);
    });
  });
});
