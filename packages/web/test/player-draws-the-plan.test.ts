/**
 * The player against the export, moment by moment, over made-up projects: the picture the player's
 * renderer makes beside the one the export's own compositor makes of the frame plan, both without
 * WebGL (`frame-pixels.ts`). One difference is left out on purpose: of several plays on the screen
 * at once the player draws the one that goes on from where the playback is.
 */
import { Container } from 'pixi.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFERENCE_FRAMES } from '@ord/core';
import { DEFAULT_PLAYFIELD_LOOK, PerPlay, clipLayers, cursorPathOf } from '@ord/core/edit';
import type {
  EditTimeline,
  ElementClip,
  FramePlan,
  PlayFacts,
  PlayfieldClip,
  VideoClip,
} from '@ord/core/edit';
import {
  background,
  element,
  fail,
  gameplay,
  timeline,
  transform,
  transition,
  videoTrack,
} from '../../core/test/edit-fixtures.ts';
import { Compositor } from '../src/export/compose/compositor.ts';
import { createPlayContext } from '../src/play/playback-context.ts';
import { PlayerFailure } from '../src/play/player-failure.ts';
import { PlayerPlays } from '../src/play/player-plays.ts';
import { projectVideoLook } from '../src/playback/video-look.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { UndrawnLog } from '../src/render/pack/undrawn.ts';
import { createObjectPlayStates } from '../src/render/types.ts';
import type { HudState, RenderFrame } from '../src/render/types.ts';
import type { Pixel } from './frame-pixels.ts';
import { makeMap } from './play-helpers.ts';
import { FACTS, timingOf } from './project-fixtures.ts';
import { UnpaintedRenderers } from './unpainted-renderer.ts';

const renderers = vi.hoisted(() => ({ of: (_skin: string): unknown => null }));
vi.mock('../src/window-full-screen.ts', () => ({ windowFullScreen: () => ({}) }));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    of = (look: { skinId: string }) => renderers.of(look.skinId);
  },
}));
/** The skins the elements were told the play is drawn in, in the last frame. */
const named = new Set<string | undefined>();
beforeAll(() => {
  // PixiJS asks a canvas for a WebGL context to learn the shader precision the first time a filter
  // is made; there is no page here, so it is given one that answers.
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
  vi.spyOn(PackElement.prototype, 'update').mockImplementation((state) => {
    named.add(state.skinId);
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => named.clear());

const FAIL_AT = 3000;
/** The cursor crosses the field over the play: only a background that follows it reads it. */
const PLAYED: PlayFacts = {
  ...FACTS,
  play: { ...FACTS.play, start: 0, failTime: FAIL_AT },
  cursor: cursorPathOf([
    { time: 0, position: { x: 0, y: 0 }, keys: [] },
    { time: FAIL_AT, position: { x: 512, y: 384 }, keys: [] },
  ]),
};
const PLAYFIELD = { x: 320, y: 90, width: 1280, height: 900 };
const NO_OBJECTS = createObjectPlayStates(makeMap([]));
const HUD: HudState = {
  score: 0,
  combo: 0,
  accuracy: 1,
  client: 'stable',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] } as never,
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
};

/** An element of its own look, over beatmap time `from` to `to` when it reads the replay. */
function mark(name: string, start: number, duration: number, replay = true): ElementClip {
  return element(name, 'image', start, duration, {
    options: { file: '', name },
    transform: transform({ x: 0, y: 0, width: 100, height: 100 }),
    ...(replay ? { replay: { inPoint: start - 500 } as ElementClip['replay'] } : {}),
  });
}

const skin = (skinId: string, cursorSize = 1) => ({
  look: { ...DEFAULT_PLAYFIELD_LOOK, skinId, cursorSize },
});

/** Tracks from the lowest: the play starts at 500 ms of the video. */
function project(...tracks: (VideoClip[] | ReturnType<typeof videoTrack>)[]): EditTimeline {
  const video = tracks.map((track, at) =>
    Array.isArray(track) ? videoTrack(`t${at}`, track) : track,
  );
  return timeline({ video, playExtent: { start: 0, end: FAIL_AT } });
}

function player(line: EditTimeline) {
  const { timing } = timingOf(() => line, PLAYED);
  const failure = new PlayerFailure({
    time: FAIL_AT,
    clockRate: 1,
    timeline: () => line,
    withoutProject: () => ({ duration: 600 }),
    boxes: () => new Map([['playfield', PLAYFIELD]]),
    failing: timing.failing,
  });
  const context = createPlayContext({ options: {}, controller: {}, chrome: {} } as never);
  context.loaded = { failure, studio: { timing } } as never;
  const games = new UnpaintedRenderers();
  renderers.of = (id) => games.of(id);
  const renderer = games.of('builtin:clean');
  new PlayerPlays(renderer, {
    container: {} as never,
    play: {} as never,
    hostEnvironment: {} as never,
    timeline: () => line,
    lookAt: (moment) => context.timing.look(moment),
    skins: async () => null,
    onProblem: () => {},
    onSkins: () => {},
  });
  renderer.setVideo(projectVideoLook({ timeline: line }, context.timing));
  const objects = NO_OBJECTS;
  const draw = (time: number): Shown => {
    named.clear();
    renderer.render({ time, cursor: null, hud: HUD, objects, wallTime: 0 });
    return shownBy(games);
  };
  return {
    draw,
    renderer,
    clock: (time: number) => context.timing.clock(time),
    /** Shows the failure effect at each of `steps` (0–1), as the controller does. */
    failing(steps: readonly number[], see: (shown: Shown) => void): void {
      const run = failure.begin()!;
      renderer.setOverlay(run.display);
      for (const progress of steps) {
        const time = run.moveTo(progress);
        run.draw(renderer.playPicture, renderer.frameSize);
        see(draw(time));
      }
      renderer.setOverlay(null);
      run.end();
    },
  };
}

/** Points all over the frame, on no edge of anything in the projects. */
const POINTS = [0.03, 0.17, 0.31, 0.46, 0.58, 0.72, 0.91].flatMap((across) =>
  [0.04, 0.22, 0.41, 0.63, 0.88].map((down) => [across, down] as const),
);

/** What each of the `POINTS` shows. */
type Shown = readonly Pixel[];

const shownBy = ({ pixels }: UnpaintedRenderers): Shown =>
  POINTS.map(([across, down]) => pixels.at(across, down));

/** Compares the first point that differs by more than rounding. */
function expectSame(player: Shown, video: Shown, when: string): void {
  const at = player.findIndex((pixel, i) =>
    [...pixel.keys(), ...video[i]!.keys()].some(
      (part) => Math.abs((pixel.get(part) ?? 0) - (video[i]!.get(part) ?? 0)) > 1e-6,
    ),
  );
  if (at < 0) return;
  expect(player[at], `${when}, at ${POINTS[at]!.join(' ')}`).toEqual(video[at]);
}

const isPlay = (kind: string): boolean => kind === 'play' || kind === 'fail';

/** `plan`, of several plays at once with that of clip `shown` alone. */
function withOnePlay(plan: FramePlan, shown: string | undefined): FramePlan {
  if (clipLayers(plan.layers).filter(({ kind }) => isPlay(kind)).length < 2) return plan;
  const layers = plan.layers
    .flatMap((layer) =>
      layer.kind === 'dissolve' && isPlay(layer.from.kind) && isPlay(layer.to.kind)
        ? [layer.from, layer.to]
        : [layer],
    )
    .filter((layer) => !isPlay(layer.kind) || ('clipId' in layer && layer.clipId === shown));
  return { ...plan, layers };
}

/** The export's picture of `line` at video time `at`, of several plays that of clip `shown`. */
function exported(line: EditTimeline, at: number, shown: string | undefined): Shown {
  const { plans } = timingOf(() => line, PLAYED);
  const games = new UnpaintedRenderers('export');
  games.of('builtin:clean');
  const front = (key: string): Container =>
    new Container({ label: `element ${key}`, children: [new Container()] });
  const compositor = new Compositor({
    games: new PerPlay({
      host: games.of('builtin:clean'),
      of: ({ skinId }: { skinId: string }) => games.of(skinId),
    } as never),
    timeline: line,
    facts: new PerPlay(PLAYED),
    size: games.pixels.size,
    makeShot: (index) => {
      const frame: RenderFrame = { time: 0, cursor: null, hud: HUD, objects: NO_OBJECTS };
      return {
        session: { prepare() {}, begin() {}, update() {}, stop() {} } as never,
        music: {
          set(time: number) {
            frame.time = time;
          },
        } as never,
        captured: { frame, notifications: [] },
        index,
        time: Number.NaN,
      };
    },
    scenes: new Map(),
    storyboard: null,
    undrawn: new UndrawnLog(),
    elements: new PerPlay({
      has: () => true,
      box: (_key: string, rect: unknown) => rect ?? REFERENCE_FRAMES.horizontal,
      styleOf: () => 'style',
      show: (key: string) => ({ under: null, front: front(key) }),
      textLines: () => null,
      failureOf: () => null,
    } as never),
    results: new PerPlay(HUD),
    resolvedRects: new Map([['playfield', PLAYFIELD]]),
  });
  compositor.beginFrame();
  compositor.compose(withOnePlay(plans.at(at)!, shown), at, null);
  compositor.endFrame();
  const picture = shownBy(games);
  compositor.dispose();
  return picture;
}

/** The skin of the play `shown` has. */
const skinIn = (shown: Shown): string | undefined =>
  shown
    .flatMap((pixel) => [...pixel.keys()])
    .find((part) => part.startsWith('play '))
    ?.split(' ')[1];

type Align = 'start' | 'center' | 'end';
/** A transition between the clips `a` and `b`. */
const joined = (kind: 'crossDissolve' | 'dipToBlack', align: Align = 'center') =>
  transition('join', kind, 800, { edge: 'join', left: 'a', right: 'b', align });

const eachPlay = (line: EditTimeline, change: (clip: PlayfieldClip) => void): EditTimeline => {
  for (const track of line.video) {
    for (const clip of track.clips) if (clip.kind === 'playfield') change(clip);
  }
  return line;
};

/** Every tenth of a second of the play, `at` in the video. */
const TIMES = Array.from({ length: 30 }, (_, i) => i * 100 + 50);

describe('every moment of a play', () => {
  const plain = (): EditTimeline =>
    project(
      [background('bg', 0, 5000, { dim: 0.3, blur: 6 })],
      [gameplay('main', 500, 0, FAIL_AT)],
      [mark('score', 500, FAIL_AT)],
    );
  const faded = transform();
  faded.opacity = {
    value: 1,
    keys: [
      { id: 'a', at: 1000, value: 1, curve: [0, 0, 1, 1] },
      { id: 'b', at: 2500, value: 0.2, curve: 'hold' },
    ],
  };
  faded.scale = { value: 0.5, keys: [] };
  faded.position = { value: [120, -40], keys: [] };
  faded.crop = { value: [0.125, 0, 0, 0.25], keys: [] };

  const backgrounds = (a: VideoClip, b: VideoClip): EditTimeline => {
    const line = plain();
    line.video[0] = videoTrack('bg', [a, b], { transitions: [joined('crossDissolve')] });
    line.video.unshift(videoTrack('lowest', [mark('lost', 500, FAIL_AT)]));
    return line;
  };
  const dipping = (align: Align) => (): EditTimeline =>
    project(
      [background('bg', 0, 5000)],
      videoTrack(
        'plays',
        [
          gameplay('a', 500, 0, 1500, skin('builtin:clean')),
          gameplay('b', 2000, 1500, FAIL_AT, skin('builtin:flat', 2)),
        ],
        { transitions: [joined('dipToBlack', align)] },
      ),
      [mark('over', 500, FAIL_AT)],
    );

  const PROJECTS: Record<string, () => EditTimeline> = {
    'dipping to black before a cut': dipping('end'),
    'dipping to black around a cut': dipping('center'),
    'dipping to black after a cut': dipping('start'),
    'as a simple project has it': plain,
    'with the track of the play hidden': () => {
      const line = plain();
      line.video[1]!.disabled = true;
      return line;
    },
    'with a play cut short and hidden': () => {
      const line = plain();
      line.video[1]!.clips = [gameplay('main', 1500, 1000, 2000)];
      line.video[1]!.disabled = true;
      return line;
    },
    'with every play clip switched off': () =>
      eachPlay(plain(), (clip) => {
        clip.disabled = true;
      }),
    'with one of two play clips switched off': () => {
      const line = plain();
      line.video[1]!.clips = [
        gameplay('a', 500, 0, 1500),
        gameplay('b', 2000, 1500, FAIL_AT, { disabled: true }),
      ];
      return line;
    },
    'with no play clip': () => {
      const line = plain();
      line.video[1]!.clips = [];
      return line;
    },
    'over a background shorter than the play': () => {
      const line = plain();
      line.video[0]!.clips = [background('bg', 1000, 1200)];
      return line;
    },
    'over a background that fades, moved, scaled and cropped': () => {
      const line = plain();
      line.video[0]!.clips = [background('bg', 0, 5000, { transform: faded })];
      return line;
    },
    'over a background that follows the cursor': () => {
      const line = plain();
      line.video[0]!.clips = [background('bg', 0, 5000, { dim: 0.3, blur: 6, follow: 0.1 })];
      return line;
    },
    'over two backgrounds, one on the other': () => {
      const line = plain();
      line.video.splice(
        1,
        0,
        videoTrack('second', [background('top', 1500, 900, { transform: faded })]),
      );
      return line;
    },
    'with elements under the background, between it and the play, and over the play': () =>
      project(
        [mark('lost', 500, FAIL_AT)],
        [background('bg', 1000, 1000, { transform: faded })],
        [mark('under', 500, FAIL_AT)],
        [gameplay('main', 500, 0, FAIL_AT)],
        [mark('over', 500, FAIL_AT)],
      ),
    'with the play fading in and out': () =>
      eachPlay(plain(), (clip) => {
        Object.assign(clip, { fadeInMs: 700, fadeOutMs: 900 });
      }),
    'with an element between two plays on two tracks': () =>
      project(
        [background('bg', 0, 5000)],
        [gameplay('a', 500, 0, 1500)],
        [mark('between', 500, FAIL_AT)],
        [gameplay('b', 2000, 1500, FAIL_AT, skin('builtin:flat', 2))],
      ),
    'dissolving between two plays of two skins': () =>
      project(
        [background('bg', 0, 5000)],
        videoTrack(
          'plays',
          [
            gameplay('a', 500, 0, 1500, skin('builtin:clean')),
            gameplay('b', 2000, 1500, FAIL_AT, skin('builtin:flat', 2)),
          ],
          { transitions: [joined('crossDissolve', 'center')] },
        ),
        [mark('over', 500, FAIL_AT)],
      ),
    'dissolving between two elements': () => {
      const line = plain();
      line.video[2] = videoTrack('marks', [mark('a', 500, 1500), mark('b', 2000, 1500)], {
        transitions: [joined('crossDissolve', 'center')],
      });
      return line;
    },
    'dissolving between two clips of one dark background': () =>
      backgrounds(
        background('a', 0, 2000, { dim: 0.7 }),
        background('b', 2000, 3000, { dim: 0.7 }),
      ),
    'dissolving between two translucent backgrounds': () => {
      const [a, b] = [background('a', 0, 2000), background('b', 2000, 3000)];
      a.transform.opacity.value = 0.8;
      b.transform.opacity.value = 0.5;
      return backgrounds(a, b);
    },
    'dissolving to a smaller background': () =>
      backgrounds(
        background('a', 0, 2000, { dim: 0.4, blur: 9 }),
        background('b', 2000, 3000, { dim: 0.6, transform: faded }),
      ),
    'dissolving from a background to an element': () =>
      backgrounds(background('a', 0, 2000, { dim: 0.4 }), mark('b', 2000, 1500)),
  };

  it.each(Object.keys(PROJECTS))('is the picture of the export: %s', (name) => {
    const line = PROJECTS[name]!();
    const { draw, clock } = player(line);
    for (const time of TIMES) {
      const moment = clock(time);
      expect(moment?.at, `${time}`).toBe(time + 500);
      const shown = draw(time);
      expectSame(shown, exported(line, time + 500, moment!.clip?.id), `${time}`);
      const skinId = skinIn(shown);
      if (skinId !== undefined) expect(named, `${time}`).toEqual(new Set([skinId]));
    }
  });
});

describe('a time of the play that the video does not have', () => {
  const inTheVideo = (): VideoClip => {
    const clip = background('bg', 0, 5000, { dim: 0.3, blur: 6 });
    clip.transform.opacity.value = 0.8;
    clip.transform.scale.value = 0.5;
    return clip;
  };
  const cut = (): EditTimeline =>
    project(
      [inTheVideo()],
      [gameplay('a', 500, 0, 1000), gameplay('b', 1500, 2000, FAIL_AT)],
      [mark('score', 500, FAIL_AT)],
    );
  const starting = (kind: 'crossDissolve' | 'dipToBlack', clip: string) =>
    transition('first', kind, 800, { edge: 'start', clip });

  const PROJECTS: Record<string, () => EditTimeline> = {
    'cut out of the middle': cut,
    'cut out behind a dip to black on the first clip': () => {
      const line = cut();
      line.video[1]!.transitions = [starting('dipToBlack', 'a')];
      return line;
    },
    'over a background that fades in': () => {
      const line = cut();
      const bg = Object.assign(inTheVideo(), { start: 500, duration: 4500, fadeInMs: 500 });
      line.video[0]!.clips = [bg];
      return line;
    },
    'over a background that dissolves in': () => {
      const line = cut();
      line.video[0]!.clips = [Object.assign(inTheVideo(), { start: 500, duration: 4500 })];
      line.video[0]!.transitions = [starting('crossDissolve', 'bg')];
      return line;
    },
    'over a background that dissolves from another where the play starts': () => {
      const line = cut();
      line.video[0] = videoTrack(
        'bg',
        [
          background('a', 0, 500, { dim: 0.9 }),
          { ...inTheVideo(), id: 'b', start: 500, duration: 4500 } as VideoClip,
        ],
        { transitions: [joined('crossDissolve')] },
      );
      return line;
    },
    'over a background that starts after the play': () => {
      const line = cut();
      line.video[0]!.clips = [
        Object.assign(inTheVideo(), { start: 900, duration: 2000 }),
        background('later', 2900, 900, { dim: 0.9 }),
      ];
      return line;
    },
    'over a background that starts after the play, with an earlier one switched off': () => {
      const line = cut();
      line.video[0]!.clips = [
        background('off', 700, 100, { disabled: true }),
        Object.assign(inTheVideo(), { start: 900, duration: 2000 }),
      ];
      return line;
    },
    'over a lower background that is switched off': () => {
      const line = cut();
      line.video.unshift(
        videoTrack('hidden', [background('hidden', 0, 5000)], { disabled: true }),
        videoTrack('off', [background('off', 0, 5000, { disabled: true })]),
      );
      return line;
    },
    'cut off the start, behind a dip to black': () => {
      const line = cut();
      line.video[1] = videoTrack('t1', [gameplay('b', 500, 2000, FAIL_AT)], {
        transitions: [starting('dipToBlack', 'b')],
      });
      return line;
    },
  };

  it.each(Object.keys(PROJECTS))(
    'is over the background of the first play as its clip has it: %s',
    (name) => {
      const { draw, clock } = player(PROJECTS[name]!());
      const whole = project([inTheVideo()], [gameplay('main', 500, 0, FAIL_AT)]);
      for (const time of [1050, 1500, 1950]) {
        expect(clock(time), `${time}`).toBeNull();
        expectSame(draw(time), exported(whole, time + 500, 'main'), `${time}`);
      }
    },
  );
});

describe('a background that follows the cursor', () => {
  const line = (follow: number): EditTimeline =>
    project(
      [background('bg', 0, 5000, { follow })],
      [gameplay('a', 500, 0, 1000), gameplay('b', 1500, 2000, FAIL_AT)],
    );

  /** Where the picture is sampled, without the play drawn over it. */
  const picture = (shown: Shown): string[] =>
    shown.flatMap((pixel) => [...pixel.keys()].filter((part) => part.startsWith('picture')));

  it.each([
    { time: 500, when: 'over the play' },
    { time: 1500, when: 'at a time of the play that the video does not have' },
  ])('is not where a still one is $when', ({ time }) => {
    expect(player(line(0.1)).draw(time)).not.toEqual(player(line(0)).draw(time));
  });

  it.each([{ left: 'cut out' }, { left: 'disabled' }])(
    'stays where it was while the play goes through a part that is $left',
    ({ left }) => {
      const unseen = transform();
      unseen.opacity.value = 0;
      const { draw } = player(
        project(
          [background('bg', 0, 5000, { follow: 0.1 })],
          [
            gameplay('a', 500, 0, 1000, { transform: unseen }),
            ...(left === 'disabled' ? [gameplay('off', 3000, 1000, 2000, { disabled: true })] : []),
            // Not as far after the middle as `a` ends before it: the shift there is not zero.
            gameplay('b', 1500, 2400, FAIL_AT),
          ],
        ),
      );
      const first = picture(draw(300));
      const last = picture(draw(999));
      expect(last).not.toEqual(first);
      expect(picture(draw(1500))).toEqual(last);
    },
  );

  it('is where the export has it while the clip played is disabled under another play', () => {
    const unseen = transform();
    unseen.opacity.value = 0;
    const line = project(
      [background('bg', 0, 5000, { follow: 0.1 })],
      [gameplay('off', 500, 0, 1000, { disabled: true })],
      [gameplay('on', 500, 1200, FAIL_AT, { transform: unseen })],
    );
    const { draw } = player(line);
    const before = picture(draw(2800));
    const shown = picture(draw(200));
    expect(shown).toEqual(picture(exported(line, 700, 'on')));
    expect(shown).not.toEqual(before);
  });
});

describe('the player with the UI hidden', () => {
  it('keeps the elements hidden when an edit makes them again, and shows them when asked', () => {
    const line = project([background('bg', 0, 5000)], [mark('first', 500, FAIL_AT)]);
    const { draw, renderer } = player(line);
    const elements = (): string[] =>
      [...draw(1000)[0]!.keys()].filter((part) => part.startsWith('element'));
    expect(elements()).toEqual(['element first']);
    renderer.setHudShown(false);
    line.video.push(videoTrack('more', [mark('second', 500, FAIL_AT)]));
    const { timing } = timingOf(() => line, PLAYED);
    renderer.setVideo(projectVideoLook({ timeline: line }, timing));
    expect(elements()).toEqual([]);
    renderer.setHudShown(true);
    expect(elements().sort()).toEqual(['element first', 'element second']);
  });
});

describe('every moment of a failure effect', () => {
  const LENGTH = 1500;
  const failed = (look = skin('builtin:clean')): EditTimeline =>
    project(
      [background('bg', 0, 6000, { dim: 0.3 })],
      [mark('under', 500, 6000, false)],
      [
        gameplay('main', 500, 0, FAIL_AT, look),
        { ...fail('fail', 500 + FAIL_AT, LENGTH), ...look },
      ],
      [mark('watermark', 0, 6000, false)],
    );

  it.each(['builtin:clean', 'builtin:flat'])(
    'changes the play and what is under it, not what is over it, in %s',
    (skinId) => {
      const line = failed(skin(skinId));
      const steps = [0, 0.1, 0.25, 0.5, 0.75, 0.95];
      const seenAt: Shown[] = [];
      player(line).failing(steps, (shown) => seenAt.push(shown));
      steps.forEach((progress, i) => {
        const at = 500 + FAIL_AT + progress * LENGTH;
        expectSame(seenAt[i]!, exported(line, at, 'fail'), `${progress}`);
      });
    },
  );

  const dippedIn = (align: Align): EditTimeline => {
    const line = failed();
    const at = { edge: 'join', left: 'main', right: 'fail', align } as const;
    line.video[2]!.transitions = [transition('dip', 'dipToBlack', 800, at)];
    return line;
  };

  // A dip shows the clip after the cut held at its start, or the one before it going on: only the
  // time of the play drawn may differ.
  const untimed = (shown: Shown): Shown =>
    shown.map(
      (pixel) =>
        new Map([...pixel].map(([part, amount]) => [part.replace(/ \d+\.\d+ /, ' '), amount])),
    );

  it.each(['start', 'center', 'end'] as const)(
    'comes in through a dip to black at the %s of the cut as in the export',
    (align) => {
      const line = dippedIn(align);
      const { draw, clock, failing } = player(line);
      for (let time = FAIL_AT - 1000; time < FAIL_AT; time += 50) {
        const clip = clock(time)!.clip!.id;
        expectSame(untimed(draw(time)), untimed(exported(line, time + 500, clip)), `${time}`);
      }
      const steps = [0, 0.1, 0.2, 0.25, 0.3, 0.5, 0.6, 0.9];
      let step = 0;
      failing(steps, (shown) => {
        const progress = steps[step++]!;
        const video = exported(line, 500 + FAIL_AT + progress * LENGTH, 'fail');
        expectSame(untimed(shown), untimed(video), `${progress}`);
      });
      expect(step).toBe(steps.length);
    },
  );

  it.each([
    { opacity: 0.5, fadeInMs: 0 },
    { opacity: 1, fadeInMs: 400 },
  ])('is faded by the clip shown alone through a dip to black: %o', ({ opacity, fadeInMs }) => {
    const faded = (align: Align): EditTimeline => {
      const line = dippedIn(align);
      const [main, clip] = line.video[2]!.clips;
      main!.transform.opacity.value = 0.7;
      clip!.transform.opacity.value = opacity;
      clip!.fadeInMs = fadeInMs;
      return line;
    };
    const before = faded('end');
    const { draw } = player(before);
    for (const time of [FAIL_AT - 350, FAIL_AT - 150]) {
      expectSame(untimed(draw(time)), untimed(exported(before, time + 500, 'fail')), `${time}`);
    }
    const after = faded('start');
    const steps = [0, 0.1, 0.2, 0.25];
    let step = 0;
    player(after).failing(steps, (shown) => {
      const progress = steps[step++]!;
      const video = exported(after, 500 + FAIL_AT + progress * LENGTH, 'main');
      expectSame(untimed(shown), untimed(video), `${progress}`);
    });
    expect(step).toBe(steps.length);
  });
});
