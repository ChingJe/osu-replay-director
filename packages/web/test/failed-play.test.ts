/**
 * The end of a failed replay in the player: the controller, the session, the music player and the
 * project's time line together. The song is followed on a fake audio context, where a source that
 * is stopped before it starts is never heard, as in a real one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoKeyFrames, createGame, framesFromInputs, generateAutoInputs } from '@ord/core';
import { clipEnd, framePlanAt, slowedTime } from '@ord/core/edit';
import type {
  AudioClip,
  ClipLayer,
  EditTimeline,
  FailClip,
  Placement,
  PlayFacts,
  PlayfieldClip,
} from '@ord/core/edit';
import { PlaybackController } from '../src/play/playback-controller.ts';
import { PlayerFailure } from '../src/play/player-failure.ts';
import { PlayerSounds } from '../src/play/player-sounds.ts';
import { MusicPlayer } from '../src/audio/music-player.ts';
import { PlaybackSession } from '../src/playback/session.ts';
import type { RenderFrame } from '../src/render/types.ts';
import { FakeContext, buffer } from './fake-audio.ts';
import type { FakeSource } from './fake-audio.ts';
import { CIRCLE, SLIDER, SPINNER, makeMap } from './play-helpers.ts';
import { FACTS, newTimeline, timingOf } from './project-fixtures.ts';
import type { LayoutRect } from '@ord/core';
import { createPlayContext } from '../src/play/playback-context.ts';
import { PlayerPlays } from '../src/play/player-plays.ts';
import { projectVideoLook } from '../src/playback/video-look.ts';
import type { PlayRoute } from '../src/render/play-route.ts';
import { placedBox } from '../src/geometry/affine.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';

const effects = vi.hoisted(
  () =>
    [] as {
      style: string;
      theme: unknown;
      data: unknown;
      progress: number;
      opacity: number;
      place: { x: number; y: number; scale: number };
      destroyed: boolean;
    }[],
);
vi.mock('../src/scenes/failure-effect.ts', () => ({
  createFailureEffect: (style: string, options: { theme: unknown; data: unknown }) => {
    const place = { x: 0, y: 0, scale: 1 };
    const effect = { style, ...options, progress: -1, opacity: 1, place, destroyed: false };
    effects.push(effect);
    return {
      display: {
        position: { set: (x: number, y: number) => void Object.assign(place, { x, y }) },
        scale: { set: (scale: number) => void Object.assign(place, { scale }) },
      },
      gameplayTime: (at: number, progress: number, effectMs: number, rate: number) =>
        style === 'classic' ? slowedTime(at, progress, effectMs, rate) : at,
      update(_look: unknown, progress: number, _frame: unknown, opacity = 1) {
        effect.progress = progress;
        effect.opacity = opacity;
      },
      destroy() {
        effect.destroyed = true;
      },
    };
  },
}));

vi.mock('../src/window-full-screen.ts', () => ({ windowFullScreen: () => ({}) }));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    of = (look: { skinId: string }) => ({ skin: look.skinId });
  },
}));

/** What a frame draws besides the play itself. */
interface Picture {
  elements: Record<string, Placement>;
  playfield: LayoutRect | null;
  skin: string;
  play: PlayRoute['look'];
  background: PlayRoute['background'];
}

const FAIL = 3000;
const FAILED: PlayFacts = { ...FACTS, play: { ...FACTS.play, failTime: FAIL } };
const DOUBLE_TIME: PlayFacts = { ...FACTS, play: { ...FAILED.play, clockRate: 1.5 } };
const FRAME = 1000 / 60;
/** From a start of the song to its first sound, ms. */
const START_LEAD = 20;
const PLAYFIELD: LayoutRect = { x: 320, y: 90, width: 1280, height: 900 };
/** The song keeps each frame's speed until the next, so it is slowed a few frames sooner than on the exact curve. */
const LENGTH_SLACK = 5 * FRAME;
/** A stretched song takes a new speed at most every 40 ms, so it ends up to two and a half such steps sooner. */
const STEPPED_SLACK = 100 + 1e-6;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type FailSound = Extract<AudioClip, { part: 'fail' }>;

/** The failure effect clip of `line` and its sound. */
function failureOf(line: EditTimeline): { clip: FailClip; sound: FailSound } {
  const clip = line.video.flatMap((track) => track.clips).find((each) => each.kind === 'fail');
  const sound = line.audio
    .flatMap((track) => track.clips)
    .find((each): each is FailSound => each.kind === 'gameplayAudio' && each.part === 'fail');
  if (clip === undefined || sound === undefined) throw new Error('A failed play has both clips');
  return { clip, sound };
}

/** The project of the failed play, its failure `durationMs` long. */
function failedProject(
  style: FailClip['style'],
  durationMs = 1500,
  facts: PlayFacts = FAILED,
): EditTimeline {
  const line = newTimeline(undefined, facts);
  const { clip, sound } = failureOf(line);
  clip.style = style;
  clip.duration = durationMs;
  sound.duration = durationMs;
  return line;
}

interface RigOptions {
  readonly project: EditTimeline | null;
  readonly start?: number;
  readonly speed?: number;
  readonly audioOffsetMs?: number;
  /** Frames drawn per second. */
  readonly hz?: number;
  readonly doubleTime?: boolean;
  /** The user pauses this long after the fail. */
  readonly pauseAfterMs?: number;
}

function rig({
  project,
  start = 0,
  speed = 1,
  audioOffsetMs = 0,
  hz = 60,
  doubleTime = false,
  pauseAfterMs = Infinity,
}: RigOptions) {
  const facts = doubleTime ? DOUBLE_TIME : FAILED;
  const frameMs = 1000 / hz;
  effects.length = 0;
  const context = new FakeContext();
  const music = new MusicPlayer(context, { now: context.now });
  music.setBuffer(buffer(30));
  const beatmap = makeMap([CIRCLE, SLIDER, SPINNER]);
  const frames = framesFromInputs(generateAutoInputs(beatmap));
  const handle = { setRate() {}, setVolume() {}, stop() {} };
  const hitSounds = {
    playHitSound: () => handle,
    playSliderTick: () => handle,
    playSkinSound: () => handle,
    startSliderSlide() {},
    stopSliderSlide() {},
    loopSkinSound: () => handle,
  };
  const sounds = new PlayerSounds({
    bank: {} as never,
    data: { skin: { ini: { general: {} } } } as never,
    skinId: 'builtin:clean',
    own: {} as never,
    facts,
    frameMs: () => frameMs,
    timeline: () => project,
    skins: async () => null,
    onProblem: () => {},
  });
  const failure = new PlayerFailure({
    time: FAIL,
    clockRate: facts.play.clockRate,
    timeline: () => project,
    withoutProject: () => ({ style: 'freeze', duration: 600, theme: 'settings' as never }),
    sources: () => ({
      markedFailTime: FAIL,
      firstObjectTime: 1000,
      lastObjectEnd: 6000,
      clockRate: facts.play.clockRate,
    }),
    boxes: () => new Map([['playfield', PLAYFIELD]]),
  });
  const shown = timingOf(() => project!, facts);
  const player = createPlayContext({ options: {}, controller: {}, chrome: {} } as never);
  player.loaded = { failure, studio: { timing: shown.timing } } as never;
  const { timing } = player;
  let route: PlayRoute | null = null;
  let routing: ((at: number | null) => PlayRoute | null) | null = null;
  const host = {
    setPlayRouting(next: typeof routing) {
      routing = next;
    },
  };
  new PlayerPlays(host as never, {
    container: {} as never,
    play: {} as never,
    hostEnvironment: {} as never,
    timeline: () => project,
    playAt: (at) => (project === null ? null : timing.play(at)),
    skins: async () => null,
    onProblem: () => {},
    onSkins: () => {},
  });
  const drawn: number[] = [];
  let hudShown = true;
  /** What the project draws now, as the renderer is given it at the load and after each edit. */
  const lookNow = () => projectVideoLook({ timeline: project }, timing);
  let look = lookNow();
  /** What the last frame has, as the player's renderer asks for it. */
  let picture: Picture | null = null;
  const renderer = {
    render: ({ time }: RenderFrame) => {
      drawn.push(time);
      if (project === null) return;
      const at = look.clock!(time);
      route = routing!(at);
      picture = {
        elements: hudShown
          ? Object.fromEntries(
              [...(look.shown!(at) ?? [])].map(([id, { placement }]) => [id, placement]),
            )
          : {},
        playfield: look.playfield!(at),
        skin: (route!.game as unknown as { skin: string }).skin,
        play: route!.look,
        background: route!.background,
      };
    },
    reset() {},
    setHudShown(shown: boolean) {
      hudShown = shown;
    },
    stageLook: { play: { y: 0 } },
    frameSize: { width: 1280, height: 720 },
    setOverlay() {},
  };
  const session = new PlaybackSession({
    beatmap,
    frames,
    keyFrames: autoKeyFrames(frames),
    createGame: () => createGame(beatmap, { mods: doubleTime ? [{ acronym: 'DT' }] : [] }),
    introStart: start,
    renderer,
    music,
    hitSounds,
    musicLevelAt: (time) => sounds.musicAt(time),
    songSpeedAt: (time) => failure.songSpeedAt(time),
    audioOffsetMs: () => audioOffsetMs,
  });
  let callback: (() => void) | null = null;
  const controller = new PlaybackController({
    music,
    toast() {},
    exit() {},
    scheduler: {
      request: (next) => {
        callback = next;
        return 1;
      },
      cancel() {},
      now: context.now,
    },
  });
  controller.attach({
    session,
    renderer: renderer as never,
    // The timeline ends a second after the last object, which may be before the effect does.
    range: { start, end: FAIL + 700 },
    skipTarget: null,
    panel: { setSpeed() {}, setHudHidden() {}, update() {}, markerJump: () => null },
    autoSession: () => session,
    fail: failure,
  });
  controller.setSpeed(speed);
  controller.start();
  const ends = new Map<FakeSource, number>();
  const tick = (): void => {
    context.advance(frameMs);
    // A song that is stretched is rendered piece by piece on a timer.
    vi.advanceTimersByTime(frameMs);
    const run = callback;
    callback = null;
    run?.();
    for (const source of context.sources) {
      // A stop at once ends a source whose stop was scheduled for later.
      if (!source.stopped) continue;
      const end = source.stopAt ?? context.currentTime;
      ends.set(source, Math.min(ends.get(source) ?? Infinity, end));
    }
  };
  const sounding = (at: number): FakeSource | undefined =>
    context.sources.find(
      (source) =>
        source.started!.when <= at &&
        at < Math.min(ends.get(source) ?? Infinity, source.started!.when + source.buffer!.duration),
    );
  /** How long nothing sounds between two context times, ms. */
  const silence = (from: number, to: number): number => {
    let ms = 0;
    for (let at = from; at < to; at += 0.001) if (sounding(at) === undefined) ms++;
    return ms;
  };
  /**
   * Plays to the fail (`jump`: jumps onto it while playing) and through what follows until the
   * play stops; a line for each frame after the fail.
   */
  const playOut = (reach: 'play' | 'jump' = 'play') => {
    controller.playFromStart();
    while (session.time < (reach === 'jump' ? 2000 : FAIL)) tick();
    if (reach === 'jump') controller.run({ type: 'jump', ms: 5000 });
    const from = context.currentTime;
    const steps: { ms: number; rate: number; gain: number; drawn: number }[] = [];
    for (let left = 600; session.playing && left > 0; left--) {
      steps.push({
        ms: (context.currentTime - from) * 1000,
        rate: sounding(context.currentTime)?.playbackRate.value ?? 0,
        gain: context.gains[0]!.gain.value,
        drawn: drawn.at(-1)!,
      });
      tick();
      if ((context.currentTime - from) * 1000 >= pauseAfterMs) controller.pause();
    }
    const to = context.currentTime;
    const silentMs = silence(from + (reach === 'jump' ? START_LEAD / 1000 : 0), to);
    return { lengthMs: (to - from) * 1000, silentMs, steps, stoppedAt: drawn.at(-1)! };
  };
  return {
    /** The project was edited: the renderer is given its look again. */
    redraw() {
      look = lookNow();
    },
    context,
    music,
    session,
    controller,
    tick,
    playOut,
    hudShown: () => hudShown,
    picture: () => picture,
  };
}

/** The step of `steps` nearest `ms` after the fail. */
const near = <T extends { ms: number }>(steps: readonly T[], ms: number): T =>
  steps.reduce((best, each) => (Math.abs(each.ms - ms) < Math.abs(best.ms - ms) ? each : best));

describe('a failed replay with a Classic failure effect in the project', () => {
  it('winds the song down on one source, with no gap, over the length of the clip', () => {
    const { playOut, context } = rig({ project: failedProject('classic') });
    const { lengthMs, silentMs, steps } = playOut();
    expect(silentMs).toBe(0);
    expect(context.sources).toHaveLength(1);
    expect(Math.abs(lengthMs - 1500)).toBeLessThan(LENGTH_SLACK);
    for (const ms of [300, 750, 1200]) {
      expect(near(steps, ms).rate).toBeCloseTo(1 - ms / 1500, 1);
      expect(near(steps, ms).gain).toBeCloseTo(1, 2);
    }
  });

  it('draws the play on the video’s curve and stops where the video does', () => {
    const { playOut, controller } = rig({ project: failedProject('classic') });
    const { steps, stoppedAt } = playOut();
    // Each frame's speed holds until the next, so the picture may be up to a frame ahead.
    expect(Math.abs(near(steps, 750).drawn - slowedTime(FAIL, 0.5, 1500, 1))).toBeLessThan(FRAME);
    expect(stoppedAt).toBeCloseTo(slowedTime(FAIL, 1, 1500, 1), 6);
    expect(effects).toEqual([
      expect.objectContaining({ style: 'classic', progress: 1, destroyed: false }),
    ]);
    controller.seekTo(1000);
    expect(effects[0]!.destroyed).toBe(true);
  });

  it('is as long as the clip says, slower in a slower preview, and has no gap at another preview speed', () => {
    const long = rig({ project: failedProject('classic', 3000) }).playOut();
    expect(Math.abs(long.lengthMs - 3000)).toBeLessThan(LENGTH_SLACK);
    const slow = rig({ project: failedProject('classic'), speed: 0.5 }).playOut();
    expect(Math.abs(slow.lengthMs - 3000)).toBeLessThan(LENGTH_SLACK);
    expect(slow.silentMs).toBe(0);
  });

  describe.each([60, 144])('at %i frames a second', (hz) => {
    describe.each([500, 800, 1500])('over %i ms', (durationMs) => {
      it.each([
        { name: 'at 1.5x', speed: 1.5 },
        { name: 'at 2x', speed: 2 },
        { name: 'with DT, which keeps the pitch', doubleTime: true },
        { name: 'after a jump onto the fail', reach: 'jump' as const },
      ])('the song never falls silent $name', ({ reach, ...options }) => {
        const facts = options.doubleTime ? DOUBLE_TIME : FAILED;
        const project = failedProject('classic', durationMs, facts);
        const { silentMs, lengthMs } = rig({ project, hz, ...options }).playOut(reach);
        expect(silentMs).toBe(0);
        const wanted = durationMs / (options.speed ?? 1);
        expect(Math.abs(lengthMs - wanted)).toBeLessThan(STEPPED_SLACK);
      });
    });
  });

  it('shows the effect and is silent when the project has no failure sound', () => {
    const project = failedProject('classic');
    failureOf(project).sound.disabled = true;
    const { steps, lengthMs } = rig({ project }).playOut();
    expect(Math.abs(lengthMs - 1500)).toBeLessThan(LENGTH_SLACK);
    expect(near(steps, 300).gain).toBe(0);
  });

  it('does not run ahead of the fail with an audio offset', () => {
    const { steps, stoppedAt } = rig({
      project: failedProject('classic'),
      audioOffsetMs: 100,
    }).playOut();
    expect(steps[0]!.drawn).toBeLessThan(FAIL + FRAME);
    expect(stoppedAt).toBeCloseTo(slowedTime(FAIL, 1, 1500, 1), 6);
  });
});

describe('a failed replay with a Freeze failure effect in the project', () => {
  it('holds the picture at the fail while the song plays on and fades out in half a second', () => {
    const { playOut, context, picture } = rig({ project: failedProject('freeze') });
    const { lengthMs, silentMs, steps, stoppedAt } = playOut();
    expect(silentMs).toBe(0);
    expect(context.sources).toHaveLength(1);
    expect(Math.abs(lengthMs - 1500)).toBeLessThan(LENGTH_SLACK);
    expect(new Set(steps.map((step) => step.drawn))).toEqual(new Set([FAIL]));
    expect(stoppedAt).toBe(FAIL);
    expect(new Set(steps.map((step) => step.rate))).toEqual(new Set([1]));
    for (const ms of [100, 250, 400]) {
      expect(Math.abs(near(steps, ms).gain - (1 - ms / 500))).toBeLessThan(0.06);
    }
    expect(near(steps, 550).gain).toBe(0);
    expect(picture()!.elements).toEqual({});
  });
});

describe('which failure effect a failed replay ends with', () => {
  it('is drawn in the clip’s style and theme', () => {
    const project = failedProject('freeze');
    rig({ project }).playOut();
    const { clip } = failureOf(project);
    expect(effects).toEqual([expect.objectContaining({ style: 'freeze', theme: clip.theme })]);
  });

  it('is none without a clip: the play stops at the fail, its HUD shown', () => {
    const project = failedProject('classic');
    failureOf(project).clip.disabled = true;
    const { playOut, hudShown, session, tick } = rig({ project });
    const { lengthMs, stoppedAt } = playOut();
    expect(lengthMs).toBeLessThan(FRAME);
    expect(stoppedAt).toBe(FAIL);
    expect(effects).toEqual([]);
    expect(hudShown()).toBe(true);
    tick();
    expect(session.playing).toBe(false);
  });

  it('has the place, size and opacity of the clip, as they change over it', () => {
    const project = failedProject('freeze');
    const { clip } = failureOf(project);
    const rect = { x: 100, y: 200, width: 800, height: 600 };
    clip.transform = {
      ...clip.transform,
      rect,
      position: { value: [30, 60], keys: [] },
      scale: { value: 0.5, keys: [] },
      opacity: {
        value: 1,
        keys: [
          { id: 'a', at: 0, value: 1, curve: 'hold' },
          { id: 'b', at: 1000, value: 0.4, curve: 'hold' },
        ],
      },
    };
    const { playOut, picture, controller, tick } = rig({ project });
    playOut();
    expect(picture()!.playfield).toEqual({ x: 330, y: 410, width: 400, height: 300 });
    // The effect is scaled about the box's centre (500, 500) and moved, at 2/3 of a pixel per reference pixel.
    const { place, opacity: shown } = effects[0]!;
    expect(place.scale).toBe(0.5);
    expect(place.x).toBeCloseTo((500 * 0.5 + 30) * (2 / 3), 6);
    expect(place.y).toBeCloseTo((500 * 0.5 + 60) * (2 / 3), 6);
    expect(shown).toBeCloseTo(0.4, 6);
    controller.seekTo(1000);
    tick();
    expect(picture()!.playfield).toBeNull();
  });

  it('says where the play failed and how much of the map it got through', () => {
    rig({ project: failedProject('freeze') }).playOut();
    expect(effects[0]!.data).toEqual({ play: { failed: { atMs: 2000, fraction: 0.4 } } });
  });

  it('leaves the last frame of the play without a clip, also after a click past the fail', () => {
    const project = failedProject('classic');
    failureOf(project).clip.disabled = true;
    const moved = { x: 100, y: 100, width: 960, height: 720 };
    for (const clip of project.video.flatMap((track) => track.clips)) {
      if (clip.kind === 'playfield') clip.transform = { ...clip.transform, rect: moved };
    }
    const { playOut, picture, controller, tick } = rig({ project });
    controller.seekTo(FAIL - 1);
    tick();
    const before = picture()!;
    expect(Object.keys(before.elements).length).toBeGreaterThan(5);
    expect(before.playfield).toEqual(moved);
    playOut();
    expect(picture()).toEqual(before);
    controller.seekTo(1000);
    tick();
    controller.seekTo(FAIL + 500);
    tick();
    expect(picture()).toEqual(before);
  });

  it('is the settings’ for a playback without a project', () => {
    const { lengthMs } = rig({ project: null }).playOut();
    expect(effects).toEqual([expect.objectContaining({ style: 'freeze', theme: 'settings' })]);
    expect(Math.abs(lengthMs - 600)).toBeLessThan(LENGTH_SLACK);
  });
});

describe('Play after a pause in the middle of the failure effect', () => {
  it('starts over with the song at its place, at its own speed', () => {
    // From before the song's start, the wait for it shows a song scheduled at the slowed speed.
    const { playOut, controller, tick, session, context } = rig({
      project: failedProject('classic'),
      start: -1000,
      pauseAfterMs: 750,
    });
    playOut();
    for (let frame = 0; frame < 5; frame++) tick();
    controller.playPause();
    while (session.time < 1000) tick();
    const source = context.activeSources.at(-1)!;
    const { when, offset } = source.started!;
    expect(source.playbackRate.value).toBe(1);
    expect((offset + context.currentTime - when) * 1000).toBeCloseTo(session.time, 6);
  });
});

/** The play clips of `line`, the last one last. */
const playsOf = (line: EditTimeline): PlayfieldClip[] =>
  line.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is PlayfieldClip => clip.kind === 'playfield');

/** The export's frame plan of `line` at video time `at`, without transitions: the player has none. */
function exported(line: EditTimeline, at: number): Picture & { opacity: number } {
  const timeline = {
    ...line,
    video: line.video.map((track) => ({ ...track, transitions: [] })),
  };
  const boxes = new Map([['playfield', PLAYFIELD]]);
  const { layers } = framePlanAt(
    {
      timeline,
      facts: FAILED,
      frameMs: FRAME,
      offline: new Map(),
      styles: currentStyles(),
      resolvedRects: boxes,
    },
    at,
    at,
  );
  const clips = layers as ClipLayer[];
  const play = clips.findLast((layer) => layer.kind === 'play' || layer.kind === 'fail')!;
  const background = clips.findLast((layer) => layer.kind === 'background')!;
  const look = play.kind === 'play' ? play.look : failureOf(line).clip.look!;
  const { cursorSize, automaticCursorSize, hideHit300 } = look;
  const placed = placedBox(play.placement.rect ?? PLAYFIELD, play.placement).rect;
  return {
    elements: Object.fromEntries(
      clips
        .filter((layer) => layer.kind === 'element')
        .map((layer) => [layer.clipId, layer.placement]),
    ),
    playfield: JSON.stringify(placed) === JSON.stringify(PLAYFIELD) ? null : placed,
    skin: look.skinId,
    play: { cursorSize, automaticCursorSize, hideHit300 },
    background: { dim: background.dim, blur: background.blur },
    opacity: play.placement.opacity,
  };
}

describe.each(['classic', 'freeze'] as const)('every moment of a failed replay, %s', (style) => {
  const VARIANTS: Record<string, (line: EditTimeline) => void> = {
    'as a new project has it': () => {},
    'with no failure clip': (line) => {
      failureOf(line).clip.disabled = true;
    },
    'with the failure clip moved, scaled and faded in an edit': (line) => {
      const { clip } = failureOf(line);
      clip.transform = {
        ...clip.transform,
        rect: { x: 100, y: 200, width: 800, height: 600 },
        position: { value: [30, 60], keys: [] },
        scale: {
          value: 1,
          keys: [
            { id: 'a', at: 0, value: 1, curve: [0, 0, 1, 1] },
            { id: 'b', at: 1500, value: 0.5, curve: 'hold' },
          ],
        },
        opacity: { value: 0.4, keys: [] },
      };
    },
    'with an element kept over the effect': (line) => {
      const { clip } = failureOf(line);
      const element = line.video
        .flatMap((track) => track.clips)
        .find((each) => each.kind === 'element' && clipEnd(each, 1) === clip.start)!;
      (element as { duration: number }).duration += 5000;
    },
    'cut in two skins, the failure in a third': (line) => {
      for (const track of line.video) {
        const at = track.clips.findIndex((clip) => clip.kind === 'playfield');
        if (at < 0) continue;
        const first = track.clips[at] as PlayfieldClip;
        const look = { ...first.look, skinId: 'builtin:flat', cursorSize: 1.5, hideHit300: false };
        const start = first.start + 1000 - first.inPoint;
        const second = { ...first, id: 'second', start, inPoint: 1000, look };
        track.clips.splice(at + 1, 0, second);
        first.outPoint = 1000;
      }
      const { clip } = failureOf(line);
      clip.look = { ...clip.look!, skinId: 'builtin:arcade', cursorSize: 2 };
    },
  };

  it.each(Object.keys(VARIANTS))('is drawn as the export draws it: %s', (name) => {
    const project = failedProject(style);
    const { picture, controller, tick, session, redraw } = rig({ project });
    VARIANTS[name]!(project);
    redraw();
    const { clip } = failureOf(project);
    const play = playsOf(project).at(-1)!;
    const lastOfPlay = clipEnd(play, 1) - 1;
    const same = (at: number): void => {
      const { opacity, ...rest } = exported(project, at);
      expect(picture()).toEqual(rest);
      if (at >= clip.start && !clip.disabled) expect(effects[0]!.opacity).toBeCloseTo(opacity, 9);
    };
    const click = (time: number): void => {
      controller.seekTo(time);
      tick();
    };

    click(500);
    same(playsOf(project)[0]!.start + 500 - playsOf(project)[0]!.inPoint);
    click(FAIL - 1);
    same(lastOfPlay);
    click(FAIL);
    same(lastOfPlay);

    controller.playFromStart();
    while (session.time < FAIL) tick();
    if (clip.disabled) same(lastOfPlay);
    else {
      same(clip.start + effects[0]!.progress * clip.duration);
      while (effects[0]!.progress < 0.5) tick();
      same(clip.start + effects[0]!.progress * clip.duration);
      while (session.playing) tick();
      expect(effects[0]!.progress).toBe(1);
      same(clip.start + clip.duration - 1);
    }

    click(FAIL + 500);
    same(lastOfPlay);
  });
});

it('keeps the failure effect to its end where its clip dissolves into the results', () => {
  const project = failedProject('freeze');
  expect(project.video.flatMap((track) => track.transitions).map((each) => each.at)).toContainEqual(
    { edge: 'end', clip: 'fail' },
  );
  rig({ project }).playOut();
  expect(effects[0]).toMatchObject({ progress: 1, opacity: 1 });
});
