/**
 * A frame saved as a picture is the export's: the renderer the export draws its frames with and
 * the one that draws the saved frame are the same class, and the tests compare what each is made
 * from, the frame it is asked for and how it gets there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';

interface Made {
  readonly setup: Record<string, unknown>;
  readonly project: Record<string, unknown>;
  readonly renders: { index: number; options: Record<string, unknown> }[];
}

const fakes = vi.hoisted(() => ({
  plans: [] as unknown[],
  shows: [] as { kind: string }[],
  looks: new Map<string, unknown>(),
  viewFails: false,
  ready: false,
  drawnReady: [] as boolean[],
  gamesLeft: 0,
}));

vi.mock('../src/export/plan-renderer.ts', () => ({
  createPlanGame: async () => {
    fakes.gamesLeft++;
    return {
      canvas: {
        toBlob: (done: (blob: Blob) => void) => done(new Blob([new Uint8Array([7, 7])])),
      },
      setVideo: () => {},
      destroy: () => fakes.gamesLeft--,
    };
  },
  createShot: () => ({}),
  partsOf: () => 'parts',
  PlanRenderer: class {
    readonly renders: Made['renders'] = [];
    readonly warnings = [];
    readonly setup: unknown;
    readonly project: unknown;
    constructor(setup: unknown, project: unknown) {
      this.setup = setup;
      this.project = project;
      fakes.plans.push(this);
    }
    warmScenes(): void {}
    setScenes(): void {}
    planAt() {
      return { layers: [] };
    }
    async render(index: number, options: Record<string, unknown> = {}) {
      fakes.drawnReady.push(fakes.ready);
      this.renders.push({ index, options });
      return true;
    }
    dispose(): void {}
  },
}));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    readonly host: unknown;
    extraBytes = 0;
    constructor(host: unknown) {
      this.host = host;
    }
    async ensure() {
      await nextTurn();
      fakes.ready = true;
      return true;
    }
    dispose(): void {}
  },
}));
vi.mock('../src/export/card-views.ts', () => ({ createCardViews: async () => new Map() }));
vi.mock('../src/playback/result-hud.ts', () => ({ resultHud: () => 'result' }));
vi.mock('../src/scenes/own-covers.ts', () => ({ withOwnCovers: async (data: unknown) => data }));
vi.mock('../src/scenes/create-scene-view.ts', () => ({
  scenePackOf: () => null,
  createSceneView: async () => {
    if (fakes.viewFails) throw new Error('The card cannot be drawn.');
    return { layout: () => {}, destroy: () => {} };
  },
}));
vi.mock('../src/studio/preview/card-looks.ts', () => ({
  cardLooks: () => fakes.looks,
  cardLookKeys: () => [],
  failLooks: () => [],
}));
vi.mock('@ord/core', async (original) => ({
  ...(await original<typeof import('@ord/core')>()),
  boardQueryOf: () => ({}),
  sceneDataForCard: (data: unknown) => data,
}));
vi.mock('@ord/core/edit', async (original) => ({
  ...(await original<typeof import('@ord/core/edit')>()),
  clipLayers: () => fakes.shows,
  cardLookKey: () => 'card',
  primaryPlayfieldLook: () => ({ skinId: 'skin' }),
  skinEnvironmentOf: () => ({ skin: 'skin' }),
  skinEnvironmentsOf: () => ({ drawn: [{ skin: 'other' }], elementsOnly: [], of: () => null }),
  skinEnvironmentKey: (environment: { skin: string }) => environment.skin,
}));

const { createFrameRenderer } = await import('../src/export/frame-renderer.ts');
const { framePicture } = await import('../src/studio/preview/frame-picture.ts');

const VIDEO = {
  width: 2560,
  height: 1440,
  fps: 30,
  motionBlur: { enabled: true, frames: 4, shutter: 0.5 },
};
const timeline = { video: [], audio: [] };
const play = { data: { storyboard: null } };
const facts = { play: { end: 9000 } };
const sources = { player: 'Ann' };
const scenes = {
  data: { scene: 'data' },
  dataFor: () => ({}),
  avatarUrl: null,
  covers: async () => [],
} as never;

const input = {
  play,
  widgets: { sources },
  facts,
  look: { skinId: 'skin' },
  size: { width: VIDEO.width, height: VIDEO.height },
  fps: VIDEO.fps,
  motionBlur: VIDEO.motionBlur,
  project: { timeline, assets: [], absent: new Set(), offline: new Map(), result: 'result' },
} as unknown as Parameters<typeof framePicture>[0];

const draw = (ms: number, gone = () => false) => framePicture(input, scenes, ms, 9000, gone);
const last = (): Made => fakes.plans.at(-1) as Made;

beforeEach(() => {
  installFakeDom();
  Object.assign(fakes, {
    plans: [],
    shows: [],
    looks: new Map(),
    viewFails: false,
    ready: false,
    drawnReady: [],
    gamesLeft: 0,
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('a frame saved as a picture', () => {
  it('is drawn from what the export draws the same frame from', async () => {
    const exported = await createFrameRenderer({
      job: { timeline, video: VIDEO },
      play: { play, result: {} },
      widgets: sources,
      facts,
      absent: new Set(),
      offline: { names: new Map() },
      scenes: { data: (scenes as { data: unknown }).data },
    } as never);
    await exported.render(61);
    const ofExport = last();
    // 2.05 s is in frame 61 of 30 a second (2.033 to 2.067 s).
    expect(await draw(2050)).toEqual(new Uint8Array([7, 7]));
    const saved = last();
    expect(saved).not.toBe(ofExport);

    const made = { games: null, makeShot: null };
    expect({ ...saved.setup, ...made }).toEqual({ ...ofExport.setup, ...made });
    expect(saved.project).toEqual(ofExport.project);
    expect(saved.renders.map((render) => render.index)).toEqual([61]);
    const { options } = saved.renders[0]!;
    // The run-up the export has, whole, with every picture decoded.
    expect(options).toMatchObject({ jump: 'restart', waitForMedia: true });
    expect(options).not.toHaveProperty('warmUpFrames');
  });

  it('waits for the skins its plays are drawn in, and lets go of its renderer', async () => {
    await draw(0);
    expect(fakes.drawnReady).toEqual([true]);
    expect(fakes.gamesLeft).toBe(0);
  });

  it('is the last frame at the end of the video', async () => {
    await draw(9000);
    expect(last().renders[0]!.index).toBe(269);
  });

  it('is not saved without the card it shows, and is when the card is elsewhere', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.looks = new Map([['card', { kind: 'results', look: { styleId: 's' }, own: {} }]]);
    fakes.viewFails = true;
    expect(await draw(0)).not.toBeNull();
    fakes.shows = [{ kind: 'scene' }];
    await expect(draw(0)).rejects.toThrow('The card in this frame cannot be drawn.');
    expect(fakes.gamesLeft).toBe(0);
    fakes.viewFails = false;
    expect(await draw(0)).not.toBeNull();
    await expect(framePicture(input, null, 0, 9000, () => false)).rejects.toThrow('card');
  });

  it('is given up when the preview is let go of', async () => {
    expect(await draw(0, () => true)).toBeNull();
    expect(fakes.gamesLeft).toBe(0);
  });
});
