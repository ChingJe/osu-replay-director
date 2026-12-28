/**
 * The preview's renderer of a project with two plays: a renderer for each play in the WebGL context
 * of the first's, one set of images for a skin that both draw, and nothing left when it is let go
 * of. The renderers need a GPU (the e2e tests draw with them), so they are fakes.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import {
  DEFAULT_PLAYFIELD_SEED,
  PerPlay,
  playfieldClipsOf,
  primaryPlayfieldLook,
} from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook, PlayNumber, SkinEnvironment } from '@ord/core/edit';
import type { PlayGames } from '../src/export/play-games.ts';
import type { LoadedSkin, SkinLoans } from '../src/render/skin-loans.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const MIB = 1024 * 1024;

interface Game {
  readonly skinId: string;
  readonly context: object;
  destroyed: boolean;
}
interface Drawn {
  readonly games: PlayGames;
  readonly widgets: unknown;
  readonly makeShot: (
    index: number,
    games: PlayGames,
  ) => { readonly of: unknown; readonly widgets: unknown };
}

const fakes = vi.hoisted(() => ({
  games: [] as unknown[],
  destroyed: [] as string[],
  images: [] as { skinId: string; destroyed: boolean }[],
  plays: null as unknown,
  reserved: 0,
  fails: '',
}));

vi.mock('../src/playback/load.ts', () => ({
  loadPlaySkin: async (skinId: string, _set: unknown, look: SkinEnvironment) => ({
    skin: { name: skinId, ini: {} },
    skinId,
    ignoresBeatmapSkin: look.ignoreBeatmapSkin,
  }),
}));
vi.mock('../src/render/skin-textures.ts', () => {
  const load = async (skin: { name: string }) => {
    const entry = { skinId: skin.name, destroyed: false };
    fakes.images.push(entry);
    return {
      sources: [],
      bytes: 1024 * 1024,
      destroy: () => {
        expect(entry.destroyed).toBe(false);
        entry.destroyed = true;
      },
    };
  };
  return { loadHudSkinTextures: load, loadSkinTextures: load };
});
vi.mock('../src/render/hud/font.ts', () => ({ loadHudFont: async () => undefined }));
vi.mock('../src/render/media/media-memory.ts', () => ({
  mediaMemory: {
    onChange: () => {},
    reserve: (_owner: unknown, bytes: number) => (fakes.reserved = bytes),
  },
}));
vi.mock('../src/export/plan-renderer.ts', () => {
  const gameOf = async (
    { look, loaded, skins }: { look: PlayfieldLook; loaded: LoadedSkin; skins: SkinLoans },
    context: object,
  ) => {
    if (fakes.fails === look.skinId) throw new Error(`no skin ${look.skinId}`);
    const textures = await skins.borrow(loaded, 'whole');
    const game = {
      canvas: {},
      context,
      skinId: look.skinId,
      skin: { token: look.skinId, textures },
      skinBytes: textures.bytes,
      contextLost: false,
      destroyed: false,
      destroy: () => {
        expect(game.destroyed).toBe(false);
        game.destroyed = true;
        fakes.destroyed.push(look.skinId);
        textures.destroy();
      },
      setVideo: () => {},
      resetShot: () => {},
    };
    fakes.games.push(game);
    return game;
  };
  return {
    partsOf: () => 'parts',
    createPlanGame: (input: { play: { data: LoadedSkin } } & Parameters<typeof gameOf>[0]) =>
      gameOf({ ...input, loaded: input.play.data }, {}),
    createEnvironmentGame: (host: { context: object }, input: Parameters<typeof gameOf>[0]) =>
      gameOf(input, host.context),
    createShot: (play: unknown, widgets: unknown) => ({
      of: play,
      widgets,
      session: { stop: () => {} },
    }),
    PlanRenderer: class {
      resolvedRects = new Map();
      constructor({ plays }: { plays: unknown }) {
        fakes.plays = plays;
      }
      setTimeline(): void {}
      warmScenes(): void {}
      dispose(): void {}
    },
  };
});

const { PreviewRenderer } = await import('../src/studio/preview/preview-renderer.ts');
type Project = import('../src/studio/preview/preview-renderer.ts').PreviewProject;

const RESULTS = new PerPlay({} as never, [[2, {} as never]]);
const LINEAGE = {};

/** A time line with a playfield clip of each play, in the skins given. */
function timelineIn(first: string, second: string): EditTimeline {
  const timeline = withSecondPlay(newTimeline());
  const [clip] = playfieldClipsOf(timeline);
  const lookIn = (skinId: string): PlayfieldLook => ({ ...DEFAULT_PLAYFIELD_SEED.look, skinId });
  const other = { ...structuredClone(clip!), id: 'other', play: 2 as const, look: lookIn(second) };
  clip!.look = lookIn(first);
  const track = timeline.video.find(({ clips }) => clips.includes(clip!))!;
  timeline.video.push({ ...track, id: 'other', transitions: [], clips: [other] });
  // The elements that draw a skin's pictures are not what these tests count.
  for (const each of timeline.video) {
    each.clips = each.clips.filter(({ kind }) => kind === 'playfield');
  }
  return timeline;
}

const projectOf = (timeline: EditTimeline): Project => ({
  timeline,
  assets: [],
  absent: new Set(),
  offline: new Map(),
  results: RESULTS,
  lineage: LINEAGE,
});

function open(timeline: EditTimeline, loadedIn: { readonly [play in PlayNumber]?: string } = {}) {
  const drawn = (play: PlayNumber) => {
    const look = primaryPlayfieldLook(timeline, play);
    // The skin a play has until it is loaded again may not be the one its time line names.
    const skinId = loadedIn[play] ?? look.skinId;
    const { ignoreBeatmapSkin: ignoresBeatmapSkin } = look;
    const data = { skin: { name: skinId }, skinId, ignoresBeatmapSkin, manifest: {} };
    const widgets = { sources: { of: play } };
    return { play: { data }, widgets, facts: FACTS, look } as never;
  };
  return PreviewRenderer.create({
    container: {} as HTMLElement,
    plays: new PerPlay(drawn(1), [[2, drawn(2)]]),
    size: { width: 1280, height: 720 },
    fps: 60,
    motionBlur: { enabled: false, frames: 1, shutter: 1 } as never,
    project: projectOf(timeline),
  });
}

const alive = (): Game[] => (fakes.games as Game[]).filter(({ destroyed }) => !destroyed);
const skinsAlive = () =>
  alive()
    .map(({ skinId }) => skinId)
    .sort();
const imagesAlive = () =>
  fakes.images
    .filter(({ destroyed }) => !destroyed)
    .map(({ skinId }) => skinId)
    .sort();

beforeEach(() => {
  Object.assign(fakes, {
    games: [],
    destroyed: [],
    images: [],
    plays: null,
    reserved: 0,
    fails: '',
  });
});

it('draws each play from its own session and skin, in one context', async () => {
  const renderer = await open(timelineIn('a', 'b'));
  await renderer.prepare();
  const plays = fakes.plays as PerPlay<Drawn>;
  const [first, second] = plays.all();
  expect((first!.games.host as unknown as Game).skinId).toBe('a');
  expect((second!.games.host as unknown as Game).skinId).toBe('b');
  expect(plays.map(({ widgets }) => widgets).all()).toEqual([
    { sources: { of: 1 } },
    { sources: { of: 2 } },
  ]);
  expect(new Set(alive().map(({ context }) => context)).size).toBe(1);
  const shots = [first!.makeShot(0, first!.games), second!.makeShot(0, second!.games)];
  expect(shots[0]!.of).toMatchObject({ data: { skin: { name: 'a' } } });
  expect(shots[1]!.of).toMatchObject({ data: { skin: { name: 'b' } } });
  expect(shots.map(({ widgets }) => widgets)).toEqual([
    { sources: { of: 1 } },
    { sources: { of: 2 } },
  ]);
  // The playbacks outlive the parts: asked for again, each is the one it was.
  expect(second!.makeShot(0, second!.games)).toBe(shots[1]);
  renderer.dispose();
});

it('has one set of images for each skin drawn, whichever play changes and is changed back', async () => {
  const steps = [
    ['a', 'b'],
    ['c', 'b'],
    ['a', 'b'],
    ['a', 'c'],
    ['a', 'b'],
    ['c', 'c'],
    ['a', 'b'],
    ['b', 'a'],
    ['a', 'b'],
  ] as const;
  const renderer = await open(timelineIn('a', 'b'));
  for (const [first, second] of steps) {
    renderer.sync(projectOf(timelineIn(first, second)), null);
    await renderer.prepare();
    // What each play was loaded with stays, for as long as the renderer does.
    const ofFirst = new Set(['a', first]);
    const ofSecond = new Set(['b', second]);
    expect(skinsAlive()).toEqual([...ofFirst, ...ofSecond].sort());
    const images = [...new Set([...ofFirst, ...ofSecond])].sort();
    expect(imagesAlive()).toEqual(images);
    expect(fakes.reserved).toBe((images.length - 1) * MIB);
  }
  renderer.dispose();
  expect(alive()).toEqual([]);
  expect(imagesAlive()).toEqual([]);
});

it.each([1, 2] as const)(
  'draws play %i in the images of the skin it was loaded with, when both name another',
  async (late) => {
    const renderer = await open(timelineIn('b', 'b'), { [late]: 'a' });
    await renderer.prepare();
    expect(imagesAlive()).toEqual(['a', 'b']);
    renderer.dispose();
    expect(imagesAlive()).toEqual([]);
  },
);

it('leaves nothing when it is opened and let go of twenty times, the first play’s renderer last', async () => {
  for (let round = 0; round < 20; round++) {
    // The same skin in both plays every other time.
    const renderer = await open(timelineIn('a', round % 2 === 0 ? 'b' : 'a'));
    await renderer.prepare();
    expect(imagesAlive()).toEqual(round % 2 === 0 ? ['a', 'b'] : ['a']);
    fakes.destroyed.length = 0;
    renderer.dispose();
    expect(alive()).toEqual([]);
    expect(imagesAlive()).toEqual([]);
    expect(fakes.reserved).toBe(0);
    if (round % 2 === 0) expect(fakes.destroyed).toEqual(['b', 'a']);
  }
});

it('lets go of the first play’s renderer when the second’s cannot be made', async () => {
  fakes.fails = 'b';
  await expect(open(timelineIn('a', 'b'))).rejects.toThrow('no skin b');
  expect(alive()).toEqual([]);
  expect(imagesAlive()).toEqual([]);
});
