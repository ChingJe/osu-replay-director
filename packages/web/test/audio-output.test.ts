/**
 * Keeping the audio context running for the playback: the requests to the context, and the
 * player's controller asking for it on play and pausing when it stops by itself, with the
 * real music clock on a fake context.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MusicPlayer } from '../src/audio/music-player.ts';
import { AudioOutput, REQUEST_TIMEOUT_MS } from '../src/audio/output.ts';
import type { ControllableContextLike } from '../src/audio/output.ts';
import { PlaybackController, STALL_AFTER_MS } from '../src/play/playback-controller.ts';
import type { ControlledRenderer } from '../src/play/playback-controller.ts';
import type { ControlledSession } from '../src/playback/transport.ts';
import type { SessionStatus } from '../src/playback/session.ts';
import { FakeContext, buffer } from './fake-audio.ts';
import { sleep } from '../../../test-support/timing.ts';

/** Compile-time check: the real Web Audio context satisfies the structural type. */
export const acceptsRealContext = (context: AudioContext): ControllableContextLike => context;

/** Lets the context carry out the requests sent so far. */
function settle(): Promise<void> {
  return sleep(0);
}

function watch(output: AudioOutput) {
  let stops = 0;
  output.onStopped(() => void stops++, new AbortController().signal);
  return () => stops;
}

describe('the audio output', () => {
  it('runs after a suspend followed at once by a resume (the context still read running)', async () => {
    const context = new FakeContext();
    const output = new AudioOutput(context);
    const stops = watch(output);
    output.suspend();
    expect(context.state).toBe('running');
    output.ensureRunning();
    await settle();
    expect(context.state).toBe('running');
    expect(stops()).toBe(0);
  });

  it('asks a stopped context to run, and leaves a running one alone', async () => {
    const context = new FakeContext();
    const output = new AudioOutput(context);
    output.ensureRunning();
    expect(context.resumeCalls).toBe(0);
    context.setState('suspended');
    output.ensureRunning();
    expect(context.resumeCalls).toBe(1);
    await settle();
    expect(context.state).toBe('running');
  });

  it('says when the context stops by itself, or does not start, but not when suspended', async () => {
    const context = new FakeContext();
    const output = new AudioOutput(context);
    const stops = watch(output);
    context.setState('interrupted');
    expect(stops()).toBe(1);
    context.resumeFails = true;
    output.ensureRunning();
    await settle();
    expect(stops()).toBe(2);
    context.resumeFails = false;
    output.ensureRunning();
    await settle();
    output.suspend();
    await settle();
    expect(context.state).toBe('suspended');
    expect(stops()).toBe(2);
  });

  describe('with a request that never settles', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('says the output stopped after the timeout, and counts a late answer once', async () => {
      vi.useFakeTimers();
      const context = new FakeContext();
      const output = new AudioOutput(context);
      const stops = watch(output);
      context.setState('suspended');
      expect(stops()).toBe(1);
      context.resumeHangs = true;
      output.ensureRunning();
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 100);
      expect(stops()).toBe(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(stops()).toBe(2);
      // The late answer changes nothing: no request is counted as pending.
      context.answerResume();
      await vi.advanceTimersByTimeAsync(0);
      expect(context.state).toBe('running');
      expect(stops()).toBe(2);
      // Later changes of the state are judged as before.
      context.setState('suspended');
      expect(stops()).toBe(3);
      context.resumeHangs = false;
      output.ensureRunning();
      await vi.advanceTimersByTimeAsync(0);
      expect(context.state).toBe('running');
      expect(stops()).toBe(3);
      context.setState('interrupted');
      expect(stops()).toBe(4);
    });
  });

  it('stops telling a listener once its signal aborts', () => {
    const context = new FakeContext();
    const output = new AudioOutput(context);
    let stops = 0;
    const lifetime = new AbortController();
    output.onStopped(() => void stops++, lifetime.signal);
    lifetime.abort();
    context.setState('suspended');
    expect(stops).toBe(0);
  });
});

/** A session that is only the music clock. */
class MusicSession implements ControlledSession {
  status: SessionStatus = 'idle';
  private readonly music: MusicPlayer;
  constructor(music: MusicPlayer) {
    this.music = music;
  }
  get playing(): boolean {
    return this.music.isPlaying;
  }
  get time(): number {
    return this.music.currentTime();
  }
  pause(): boolean {
    const was = this.music.isPlaying;
    this.music.pause();
    if (this.status === 'running') this.status = 'paused';
    return was;
  }
  start(time: number): void {
    this.prepare(time);
    this.begin();
  }
  begin(): void {
    this.music.resume();
    this.status = 'running';
  }
  resume(): void {
    this.begin();
  }
  moveTo(time: number): void {
    const playing = this.playing;
    this.prepare(time);
    if (playing) this.begin();
  }
  prepare(time: number): void {
    this.music.pause();
    this.music.seek(time);
    this.status = 'idle';
  }
  update(): void {}
  stop(): void {
    this.pause();
  }
  setPlaybackSpeed(): void {}
  setRenderer(): void {}
}

function setUp() {
  const context = new FakeContext();
  const output = new AudioOutput(context);
  const music = new MusicPlayer(context, { now: context.now });
  music.setBuffer(buffer(60));
  const session = new MusicSession(music);
  const toasts: string[] = [];
  let nextFrame: (() => void) | null = null;
  const controller = new PlaybackController({
    music,
    output,
    toast: (message) => void toasts.push(message),
    exit() {},
    scheduler: {
      request: (callback) => {
        nextFrame = callback;
        return 0;
      },
      cancel() {},
      now: () => context.perf,
    },
  });
  const renderer = { render() {}, reset() {}, setHudShown() {} } as unknown as ControlledRenderer;
  controller.attach({
    session,
    renderer,
    range: { start: 0, end: 60_000 },
    skipTarget: null,
    panel: {
      setSpeed() {},
      lockSpeed() {},
      setHudHidden() {},
      update() {},
      markerJump: () => null,
    },
    autoSession: () => session,
  });
  session.start(1000);
  /** Runs the frame loop for `ms` of frames 16 ms apart. */
  const frames = (ms: number): void => {
    controller.start();
    for (let elapsed = 0; elapsed < ms; elapsed += 16) {
      context.advance(16);
      nextFrame?.();
    }
  };
  return { context, controller, session, toasts, frames };
}

describe('the player and the audio output', () => {
  it('starts the stopped output when played, and the time runs once it does', async () => {
    const { context, controller, session } = setUp();
    controller.playPause();
    expect(session.playing).toBe(false);
    context.setState('suspended');
    context.advance(500);
    controller.playPause();
    expect(context.resumeCalls).toBe(1);
    const held = session.time;
    await settle();
    context.advance(500);
    expect(session.playing).toBe(true);
    expect(session.time).toBeCloseTo(held + 500, 3);
  });

  it('asks for the output when a drag, a jump or a new Auto play goes on playing', () => {
    const { context, controller } = setUp();
    // Stopped, and the change not dispatched yet.
    const stopQuietly = (): void => {
      context.state = 'suspended';
      context.frozenAt = context.currentTime;
    };
    stopQuietly();
    controller.scrubStart();
    controller.scrubEnd();
    expect(context.resumeCalls).toBe(1);
    controller.step({ type: 'jump', ms: 1000 });
    expect(context.resumeCalls).toBe(2);
    controller.playAutoFrames([]);
    expect(context.resumeCalls).toBe(3);
    expect(controller.playing).toBe(true);
  });

  it('pauses, and says so, when the output stops while playing', () => {
    const { context, controller, session, toasts } = setUp();
    expect(session.playing).toBe(true);
    context.setState('suspended');
    expect(session.playing).toBe(false);
    expect(controller.playing).toBe(false);
    expect(toasts).toEqual(['The audio output stopped. Press play to try again.']);
  });

  it('pauses, and says so, when the audio clock stands still while the output reads running', () => {
    const { context, controller, session, toasts, frames } = setUp();
    frames(STALL_AFTER_MS * 2);
    expect(session.playing).toBe(true);
    expect(toasts).toEqual([]);
    // The device stops answering: the context time stands still, its state does not change.
    context.frozenAt = context.currentTime;
    frames(STALL_AFTER_MS - 50);
    expect(session.playing).toBe(true);
    frames(100);
    expect(controller.playing).toBe(false);
    expect(toasts).toEqual(['The audio device is not responding. Press play to try again.']);
  });

  it('restarts the stalled output on the next play, and the time runs again', async () => {
    const { context, controller, session, frames } = setUp();
    frames(100);
    context.frozenAt = context.currentTime;
    frames(STALL_AFTER_MS + 100);
    expect(session.playing).toBe(false);
    const { resumeCalls, suspendCalls } = context;
    controller.playPause();
    expect(context.suspendCalls).toBe(suspendCalls + 1);
    expect(context.resumeCalls).toBe(resumeCalls + 1);
    await settle();
    expect(context.state).toBe('running');
    const held = session.time;
    frames(STALL_AFTER_MS * 2);
    expect(session.playing).toBe(true);
    expect(session.time).toBeGreaterThan(held + STALL_AFTER_MS);
    // Once running again, play trusts the state as before.
    controller.playPause();
    controller.playPause();
    expect(context.resumeCalls).toBe(resumeCalls + 1);
  });

  it('does not take a gap between frames (a hidden window) for a stalled audio clock', () => {
    const { context, session, toasts, frames } = setUp();
    frames(100);
    // No frames for 5 s, and the context time has not moved yet on the first frame after them.
    const frozenAt = context.currentTime;
    context.frozenAt = frozenAt;
    context.advance(5000);
    frames(16);
    context.frozenAt = null;
    context.origin = context.perf - frozenAt * 1000;
    frames(STALL_AFTER_MS * 2);
    expect(session.playing).toBe(true);
    expect(toasts).toEqual([]);
  });

  it('starts the output once when the user comes back to a playback paused while away', async () => {
    const { context, controller, session } = setUp();
    context.setState('suspended');
    controller.cameBack();
    expect(context.resumeCalls).toBe(1);
    expect(session.playing).toBe(false);
    await settle();
    controller.cameBack();
    expect(context.resumeCalls).toBe(1);
    // Hidden while playing: paused, and the output started when shown again.
    controller.playPause();
    controller.pauseWhileAway();
    expect(session.playing).toBe(false);
    context.setState('suspended');
    controller.cameBack();
    expect(context.resumeCalls).toBe(2);
  });

  it('plays at once after a resume that answered after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const { context, controller, session, toasts } = setUp();
      context.setState('suspended');
      context.resumeHangs = true;
      controller.playPause();
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 100);
      expect(toasts).toHaveLength(1);
      // The device does not answer in time: the playback pauses and says so again.
      await vi.advanceTimersByTimeAsync(200);
      expect(session.playing).toBe(false);
      expect(toasts).toHaveLength(2);
      // It starts late: the next play runs at once, without a new request.
      context.answerResume();
      await vi.advanceTimersByTimeAsync(0);
      const resumes = context.resumeCalls;
      const held = session.time;
      controller.playPause();
      expect(context.resumeCalls).toBe(resumes);
      context.advance(500);
      expect(session.playing).toBe(true);
      expect(session.time).toBeCloseTo(held + 500, 3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets the output go when disposed', () => {
    const { context, controller, toasts } = setUp();
    controller.dispose();
    context.setState('suspended');
    expect(toasts).toEqual([]);
  });
});
