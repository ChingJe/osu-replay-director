/**
 * The player against the export, moment by moment, over made-up projects: what the player's own
 * renderer paints beside the layers of the frame plan, which are what the export's compositor is
 * told to draw. One difference is left out on purpose: of several plays on the screen at once the
 * player draws the one that goes on from where the playback is.
 */
import { Container } from 'pixi.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLAYFIELD_LOOK } from '@ord/core/edit';
import type {
  ClipLayer,
  EditTimeline,
  ElementClip,
  FailClip,
  Placement,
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
import { croppedBox, placementMap } from '../src/geometry/affine.ts';
import { createPlayContext } from '../src/play/playback-context.ts';
import { PlayerFailure } from '../src/play/player-failure.ts';
import { PlayerPlays } from '../src/play/player-plays.ts';
import { projectVideoLook } from '../src/playback/video-look.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { createObjectPlayStates } from '../src/render/types.ts';
import type { HudState } from '../src/render/types.ts';
import { makeMap } from './play-helpers.ts';
import { FACTS, timingOf } from './project-fixtures.ts';
import { UnpaintedRenderers } from './unpainted-renderer.ts';
import type { Painted } from './unpainted-renderer.ts';

const renderers = vi.hoisted(() => ({ of: (_skin: string): unknown => null }));
vi.mock('../src/window-full-screen.ts', () => ({ windowFullScreen: () => ({}) }));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    of = (look: { skinId: string }) => renderers.of(look.skinId);
  },
}));
// The letters of the stamp need a canvas that measures text.
vi.mock('../src/scenes/failure-stamp.ts', () => ({
  stampPalette: () => null,
  stampNote: () => null,
  drawStamp: () => new Container(),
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
const PLAYED: PlayFacts = { ...FACTS, play: { ...FACTS.play, start: 0, failTime: FAIL_AT } };
/** Pixels of the renderer's canvas in one of the frame (see `UnpaintedRenderers`). */
const FIT = 1280 / 1920;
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
    withoutProject: () => ({ style: 'freeze', duration: 600, theme: {} as never }),
    sources: () => null,
    boxes: () => new Map([['playfield', { x: 320, y: 90, width: 1280, height: 900 }]]),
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
  const objects = createObjectPlayStates(makeMap([]));
  const draw = (time: number): Painted[] => {
    named.clear();
    renderer.render({ time, cursor: null, hud: HUD, objects, wallTime: 0 });
    return games.painted;
  };
  return {
    draw,
    clock: (time: number) => context.timing.clock(time),
    /** Shows the failure effect at each of `steps` (0–1), as the controller does. */
    failing(steps: readonly number[], see: (painted: Painted[]) => void): void {
      const run = failure.begin()!;
      renderer.setOverlay(run.display);
      for (const progress of steps) {
        const time = run.moveTo(progress);
        run.draw(renderer.stageLook, renderer.frameSize);
        see(draw(time));
      }
      renderer.setOverlay(null);
      run.end();
    },
  };
}

interface Told {
  what: string;
  opacity: number;
  grey: boolean;
  skin?: string;
  dim?: number;
  blur?: number;
  map?: number[];
  crop?: Painted['crop'];
}

const rounded = (value: number): number => Math.round(value * 1e6) / 1e6;

function placed({ rect, ...placement }: Placement): number[] {
  if (rect !== null) throw new Error('A background has no rectangle here');
  const map = placementMap({ ...placement, rect }, [960, 540], 1);
  return [map.a, map.b, map.c, map.d, map.tx, map.ty].map((each) => rounded(each * FIT));
}

/** What the plan of `line` at video time `at` tells the compositor, the play of clip `shown` alone. */
function exported(line: EditTimeline, at: number, shown: string): Told[] {
  const { plans } = timingOf(() => line, PLAYED);
  const told: Told[] = [];
  /** `share`: how much of a dissolve is this clip's. */
  const clip = (layer: ClipLayer, share = 1): void => {
    const { opacity } = layer.placement;
    if (layer.kind === 'background') {
      const { dim, blur } = layer;
      told.push({
        what: 'background',
        opacity,
        grey: false,
        dim,
        blur,
        map: placed(layer.placement),
        crop: croppedBox({ x: 0, y: 0, width: 1920, height: 1080 }, layer.placement.crop, 1),
      });
    } else if (layer.kind === 'element') {
      told.push({
        what: `element ${layer.look}@${layer.track}`,
        opacity: opacity * share,
        grey: false,
      });
    } else if (layer.kind === 'play' && layer.clipId === shown) {
      const { skinId } = layer.look;
      told.push(
        { what: 'play', opacity, grey: false, skin: skinId },
        { what: 'cursor', opacity, grey: false, skin: skinId },
      );
    } else if (layer.kind === 'fail') {
      const { look } = clipOf<FailClip>(line, layer.clipId);
      // The classic effect fades the play by itself: only what it is drawn in is told.
      for (const what of ['play', 'cursor']) {
        told.push({ what, opacity: Number.NaN, grey: false, skin: look!.skinId });
      }
      if (layer.style === 'freeze') for (const under of told) under.grey = true;
      told.push({ what: 'failure', opacity, grey: false });
    }
  };
  for (const layer of plans.at(at)!.layers) {
    if (layer.kind === 'cover') told.push({ what: 'cover', opacity: layer.black, grey: false });
    else if (layer.kind === 'dissolve') {
      clip(layer.from, 1 - layer.amount);
      clip(layer.to, layer.amount);
    } else clip(layer);
  }
  return told
    .filter(({ opacity }) => opacity !== 0)
    .map((each) => ({ ...each, opacity: rounded(each.opacity) }));
}

const clipOf = <T extends VideoClip>(line: EditTimeline, id: string): T =>
  line.video.flatMap((track) => track.clips).find((clip) => clip.id === id) as T;

/** `painted` in the words of {@link exported}; `fades`: the failure effect fades the play itself. */
function seen(painted: readonly Painted[], fades = false): Told[] {
  return painted.map(({ what, opacity, grey, skin: drawnIn, dim, blur, map, crop }) => {
    const own = what === 'play' || what === 'cursor';
    const { a, b, c, d, tx, ty } = map;
    return {
      what,
      opacity: own && fades ? Number.NaN : rounded(opacity),
      grey,
      ...(own ? { skin: drawnIn } : {}),
      ...(what === 'background' ? { dim, blur, map: [a, b, c, d, tx, ty].map(rounded), crop } : {}),
    };
  });
}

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
  const joined = (kind: 'crossDissolve' | 'dipToBlack', align: 'start' | 'center' | 'end') =>
    transition('join', kind, 800, { edge: 'join', left: 'a', right: 'b', align });

  const PROJECTS: Record<string, () => EditTimeline> = {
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
    'dipping to black between two plays': () =>
      project(
        [background('bg', 0, 5000)],
        videoTrack('plays', [gameplay('a', 500, 0, 1500), gameplay('b', 2000, 1500, FAIL_AT)], {
          transitions: [joined('dipToBlack', 'end')],
        }),
        [mark('over', 500, FAIL_AT)],
      ),
  };

  it.each(Object.keys(PROJECTS))('is painted as the export is told: %s', (name) => {
    const line = PROJECTS[name]!();
    const { draw, clock } = player(line);
    for (const time of TIMES) {
      const moment = clock(time);
      expect(moment?.at, `${time}`).toBe(time + 500);
      const painted = draw(time);
      const shown = moment!.clip?.id ?? '';
      expect(seen(painted), `${time}`).toEqual(exported(line, time + 500, shown));
      const play = painted.find((part) => part.what === 'play');
      if (play !== undefined) expect(named).toEqual(new Set([play.skin]));
    }
  });
});

describe.each(['freeze', 'classic'] as const)('every moment of a %s failure effect', (style) => {
  const LENGTH = 1500;
  const failed = (look = skin('builtin:clean')): EditTimeline =>
    project(
      [background('bg', 0, 6000, { dim: 0.3 })],
      [mark('under', 500, 6000, false)],
      [
        gameplay('main', 500, 0, FAIL_AT, look),
        { ...fail('fail', 500 + FAIL_AT, LENGTH), style, ...look },
      ],
      [mark('watermark', 0, 6000, false)],
    );

  it.each(['builtin:clean', 'builtin:flat'])(
    'changes the play and what is under it, not what is over it, in %s',
    (skinId) => {
      const line = failed(skin(skinId));
      const steps = [0, 0.1, 0.25, 0.5, 0.75, 0.95];
      const seenAt: Told[][] = [];
      player(line).failing(steps, (painted) => seenAt.push(seen(painted, true)));
      steps.forEach((progress, i) => {
        const at = 500 + FAIL_AT + progress * LENGTH;
        expect(seenAt[i], `${progress}`).toEqual(exported(line, at, 'fail'));
      });
    },
  );
});
