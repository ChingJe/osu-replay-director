/** A saved frame and an export are drawn by the same class, from the same input, with the same run-up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerPlay } from '@ord/core/edit';
import type { PlanRenderSetup } from '../src/export/plan-renderer.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';

interface Made {
  readonly setup: PlanRenderSetup;
  readonly project: Record<string, unknown>;
  readonly renders: { index: number; options: Record<string, unknown> }[];
}

const fakes = vi.hoisted(() => ({
  plans: [] as unknown[],
  shows: [] as { kind: string; look?: string }[],
  looks: new Map<string, unknown>(),
  viewFails: false,
  ready: false,
  drawnReady: [] as boolean[],
  gamesLeft: 0,
  lost: 'no' as 'no' | 'drawing' | 'encoding',
  encoded: false,
  undrawn: [] as unknown[],
  resultHud: vi.fn((..._: unknown[]) => 'result'),
}));

vi.mock('../src/export/plan-renderer.ts', () => ({
  createPlanGame: async () => {
    fakes.gamesLeft++;
    return {
      canvas: {
        toBlob: (done: (blob: Blob) => void) => {
          fakes.encoded = true;
          done(new Blob([new Uint8Array([7, 7])]));
        },
      },
      get contextLost() {
        return fakes.lost !== 'no' && (fakes.lost === 'drawing' || fakes.encoded);
      },
      setVideo: () => {},
      destroy: () => fakes.gamesLeft--,
    };
  },
  createEnvironmentGame: async () => ({ destroy: () => {} }),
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
    undrawnClips() {
      return fakes.undrawn;
    }
    dispose(): void {}
  },
}));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    readonly host: unknown;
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
vi.mock('../src/playback/result-hud.ts', () => ({ resultHud: fakes.resultHud }));
vi.mock('../src/scenes/own-covers.ts', () => ({ withOwnCovers: async (data: unknown) => data }));
vi.mock('../src/scenes/create-scene-view.ts', () => ({
  scenePackOf: () => null,
  createSceneView: async ({ styleId }: { styleId: string }) => {
    if (fakes.viewFails || styleId === 'broken') throw new Error('The card cannot be drawn.');
    return { layout: () => {}, loadPictures: async () => {}, destroy: () => {} };
  },
}));
vi.mock('../src/studio/preview/card-looks.ts', () => ({
  cardLooks: () => fakes.looks,
}));
vi.mock('@ord/core', async (original) => ({
  ...(await original<typeof import('@ord/core')>()),
  boardQueryOf: () => ({}),
  sceneDataForCard: (data: unknown) => data,
}));
vi.mock('@ord/core/edit', async (original) => ({
  ...(await original<typeof import('@ord/core/edit')>()),
  clipLayers: () => fakes.shows,
  cardLookKey: (card: object) => JSON.stringify(card),
  primaryPlayfieldLook: () => ({ skinId: 'skin' }),
  skinEnvironmentOf: () => ({ skin: 'skin' }),
  skinEnvironmentsOf: () => ({ drawn: [{ skin: 'other' }], elementsOnly: [], of: () => null }),
  skinEnvironmentKey: (environment: { skin: string }) => environment.skin,
}));

const { createFrameRenderer } = await import('../src/export/frame-renderer.ts');
const { drawPicture } = await import('../src/studio/preview/frame-picture.ts');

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
  plays: new PerPlay({ play, widgets: { sources }, facts, look: { skinId: 'skin' } }),
  size: { width: VIDEO.width, height: VIDEO.height },
  fps: VIDEO.fps,
  motionBlur: VIDEO.motionBlur,
  project: {
    timeline,
    assets: [],
    absent: new Set(),
    offline: new Map(),
    results: new PerPlay('result'),
  },
} as unknown as Parameters<typeof drawPicture>[0];

const draw = (index: number, gone = () => false) => drawPicture(input, scenes, index, gone);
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
    lost: 'no',
    encoded: false,
    undrawn: [],
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('a frame saved as a picture', () => {
  it('is drawn from what the export draws the same frame from', async () => {
    const standardisedScores = () => [];
    const loaded = { play, result: 'the game', standardisedScores };
    const exported = await createFrameRenderer({
      job: { timeline, video: VIDEO },
      plays: new PerPlay({ play: loaded, widgets: sources, facts }),
      absent: new Set(),
      offline: { names: new Map() },
      scenes: { data: (scenes as { data: unknown }).data },
    } as never);
    expect(fakes.resultHud).toHaveBeenCalledWith('the game', sources, 9000, standardisedScores);
    await exported.render(61);
    const ofExport = last();
    expect(await draw(61)).toEqual({ png: new Uint8Array([7, 7]), undrawn: [] });
    const saved = last();
    expect(saved).not.toBe(ofExport);

    const drawnFrom = ({ setup }: Made) => {
      const { plays, ...rest } = setup;
      const own = plays.map((each) => ({ ...each, games: null, makeShot: null }));
      return { ...rest, plays: own.all() };
    };
    expect(drawnFrom(saved)).toEqual(drawnFrom(ofExport));
    // No card still waits for its view.
    expect(saved.project).toEqual({ ...(ofExport.project as object), heldScenes: new Map() });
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

  it('is not saved without the card it shows', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.looks = new Map([
      ['card', { kind: 'results', look: { styleId: 's' }, own: {}, cards: [] }],
    ]);
    fakes.shows = [{ kind: 'scene', look: 'card' }];
    fakes.viewFails = true;
    await expect(draw(0)).rejects.toThrow('A card in this frame could not be drawn.');
    expect(fakes.gamesLeft).toBe(0);
    fakes.viewFails = false;
    expect(await draw(0)).not.toBeNull();
    await expect(drawPicture(input, null, 0, () => false)).rejects.toThrow('A card');
  });

  it('is saved when only a card elsewhere in the video cannot be drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const look = { kind: 'results', look: { styleId: 's' }, own: {}, cards: [] };
    fakes.looks = new Map([
      ['card', look],
      ['broken', { ...look, look: { styleId: 'broken' } }],
    ]);
    fakes.shows = [{ kind: 'scene', look: 'card' }];
    expect(await draw(0)).not.toBeNull();
    fakes.shows = [{ kind: 'scene', look: 'broken' }];
    await expect(draw(0)).rejects.toThrow('A card');
    fakes.shows = [{ kind: 'fail' }];
    expect(await draw(0)).not.toBeNull();
  });

  it.each(['drawing', 'encoding'] as const)(
    'is not saved when the graphics driver is lost while %s',
    async (when) => {
      fakes.lost = when;
      await expect(draw(0)).rejects.toThrow(
        'The graphics driver stopped responding. Save the frame again.',
      );
      expect(fakes.gamesLeft).toBe(0);
    },
  );

  it('is given up when the preview is let go of', async () => {
    expect(await draw(0, () => true)).toBeNull();
    expect(fakes.gamesLeft).toBe(0);
  });

  it('names what a style could not draw, in the picture and in a video of two plays', async () => {
    const clip = { kind: 'element', type: 'combo', name: null, play: 2 };
    const found = {
      styleId: 'example:combo.heavy',
      reason: 'this style draws too much in one frame',
      atMs: 72_500,
    };
    fakes.undrawn = [{ clip, found }];
    expect((await draw(0))!.undrawn).toEqual([
      'Combo (style example:combo.heavy) is not drawn in this frame: this style draws too much in one frame.',
    ]);
    const second = { play: { play, result: {} }, widgets: sources, facts };
    const exported = await createFrameRenderer({
      job: { timeline: { ...timeline, others: [{ play: 2 }] }, video: VIDEO },
      plays: new PerPlay({ ...second, told: (line: string) => line }, [
        [2, { ...second, told: (line: string) => `Second play (Ann): ${line}` }],
      ]),
      absent: new Set(),
      offline: { names: new Map() },
      scenes: { data: (scenes as { data: unknown }).data },
    } as never);
    expect(exported.warnings).toEqual([]);
    expect(exported.leftOut).toEqual([
      'Second play (Ann): Combo (style example:combo.heavy) is not drawn in some frames, first at 1:12: this style draws too much in one frame.',
    ]);
  });
});
