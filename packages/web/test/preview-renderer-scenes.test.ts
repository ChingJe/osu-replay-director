/**
 * The preview's renderer when the scene data is made again (a card's board answered late): only
 * the card whose own data changed gets a new view, and it shows its old one until the new one is
 * made. The plan, the games and the views are fakes; the views say what data they were made from.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTurn, until } from '../../../test-support/timing.ts';

/** A view of a card: the data it was made from, and whether it was let go. */
interface FakeView {
  readonly style: string;
  readonly rank: number;
  destroyed: boolean;
  layout(): void;
  destroy(): void;
}

const fakes = vi.hoisted(() => ({
  /** The views asked for, in order, with the hand that finishes each (held ones wait for it). */
  made: [] as { style: string; rank: number; finish: () => void }[],
  /** Whether the views asked for from now on wait for their `finish`. */
  hold: false,
  /** The views each plan made so far draws its cards with, by the card's look key. */
  plans: [] as { scenes: ReadonlyMap<string, unknown> }[],
}));

vi.mock('../src/export/plan-renderer.ts', () => ({
  createPlanGame: async () => ({
    canvas: {},
    contextLost: false,
    setVideo: () => {},
    destroy: () => {},
  }),
  createShot: () => ({ session: { stop: () => {} } }),
  partsOf: () => 'parts',
  PlanRenderer: class {
    scenes: ReadonlyMap<string, unknown>;
    resolvedRects = new Map();
    constructor(_input: unknown, project: { scenes: ReadonlyMap<string, unknown> }) {
      this.scenes = project.scenes;
      fakes.plans.push(this);
    }
    setTimeline(): void {}
    setScenes(scenes: ReadonlyMap<string, unknown>): void {
      this.scenes = scenes;
    }
    warmScenes(): void {}
    planAt() {
      return { layers: [] };
    }
    async render() {
      return true;
    }
    textLines() {
      return null;
    }
    dispose(): void {}
  },
}));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    extraBytes = 0;
    async ensure() {
      return false;
    }
    dispose(): void {}
  },
}));
vi.mock('../src/render/pack/installed-packs.ts', () => ({
  currentStyles: () => [],
  installedPacks: () => [],
}));
vi.mock('../src/render/media/media-memory.ts', () => ({ mediaMemory: { reserve: () => {} } }));
vi.mock('../src/scenes/own-covers.ts', () => ({ withOwnCovers: async (data: unknown) => data }));
vi.mock('../src/scenes/create-scene-view.ts', () => ({
  scenePackOf: () => null,
  createSceneView: (look: { styleId: string }, data: { rank: number }) =>
    new Promise<FakeView>((resolve) => {
      const view: FakeView = {
        style: look.styleId,
        rank: data.rank,
        destroyed: false,
        layout: () => {},
        destroy: () => {
          view.destroyed = true;
        },
      };
      const finish = () => resolve(view);
      fakes.made.push({ style: look.styleId, rank: data.rank, finish });
      if (!fakes.hold) finish();
    }),
}));
// Each card is one look: its style names the board it ranks the play among.
vi.mock('../src/studio/preview/card-looks.ts', () => ({
  cardLooks: (timeline: { cards: string[] }) =>
    new Map(
      timeline.cards.map((style) => [
        `look-${style}`,
        { kind: 'results', look: { styleId: style, options: {}, theme: null }, own: {} },
      ]),
    ),
  cardLookKeys: (timeline: { cards: string[] }) => timeline.cards.map((style) => `look-${style}`),
  failLooks: () => [],
}));
vi.mock('@ord/core', async (original) => ({
  ...(await original<typeof import('@ord/core')>()),
  boardQueryOf: (_styles: unknown, choice: { styleId: string }) => ({ board: choice.styleId }),
  sceneDataForCard: (data: unknown) => data,
}));
vi.mock('@ord/core/edit', async (original) => ({
  ...(await original<typeof import('@ord/core/edit')>()),
  cardLookKey: (card: { styleId: string }) => `look-${card.styleId}`,
  clipLayers: () => [],
  skinEnvironmentOf: () => ({}),
  skinEnvironmentsOf: () => ({ drawn: [], elementsOnly: [] }),
  skinEnvironmentKey: () => '',
}));

const { PreviewRenderer } = await import('../src/studio/preview/preview-renderer.ts');
type Scenes = import('../src/studio/preview/preview-renderer.ts').PreviewScenes;
type Project = import('../src/studio/preview/preview-renderer.ts').PreviewProject;

/** A project with a card ranked among each of the boards `styles` name. */
function projectOf(...styles: string[]): Project {
  return {
    timeline: { cards: styles },
    assets: [],
    absent: new Set(),
    offline: new Map(),
    result: {},
  } as unknown as Project;
}

/**
 * Scene data as the studio makes it, the play's place on each board as `ranks` says: each made
 * anew (as the data made again after a board changed is), whether the place changed or not.
 */
function scenesOf(ranks: Record<string, number>): Scenes {
  const made = new Map<string, unknown>();
  return {
    data: { rank: 0 } as never,
    dataFor: (query) => {
      const board = (query as unknown as { board: string }).board;
      if (!made.has(board)) made.set(board, { rank: ranks[board] ?? 0 });
      return made.get(board) as never;
    },
    avatarUrl: null,
    covers: async () => [],
  };
}

const how = {
  jump: 'follow',
  quick: true,
  wait: false,
  full: false,
  abandon: () => false,
  progress: () => {},
} as const;

async function rendererOf(project: Project) {
  return PreviewRenderer.create({
    container: {} as HTMLElement,
    play: {} as never,
    widgets: { sources: null },
    facts: {} as never,
    look: {} as never,
    size: { width: 1280, height: 720 },
    fps: 60,
    motionBlur: { enabled: false, frames: 1, shutter: 1 },
    project,
  });
}

/** The view the plan drawn last draws the card of board `style` with. */
function shown(style: string): FakeView | undefined {
  return fakes.plans.at(-1)?.scenes.get(`look-${style}`) as FakeView | undefined;
}

/** A renderer drawing two cards, each ranked among its own board, with their views made and taken. */
async function twoCards() {
  const project = projectOf('global', 'country');
  const renderer = await rendererOf(project);
  renderer.sync(project, scenesOf({ global: 5, country: 2 }));
  await renderer.draw(0, how);
  await until(() => renderer.scenesPrepared, { what: 'the first views' });
  expect(shown('global')?.rank).toBe(5);
  expect(shown('country')?.rank).toBe(2);
  return { project, renderer };
}

afterEach(() => {
  fakes.made.length = 0;
  fakes.plans.length = 0;
  fakes.hold = false;
});

describe('the cards of the preview when the scene data is made again', () => {
  it('make the card whose board changed again, with its new place', async () => {
    const { project, renderer } = await twoCards();
    // The country board answered late: the play's place on it is another one now.
    renderer.sync(project, scenesOf({ global: 5, country: 1 }));
    await until(() => renderer.scenesPrepared, { what: 'the new view' });
    await renderer.draw(1, how);
    expect(shown('country')?.rank).toBe(1);
  });

  it('leave the card whose board did not change as it was', async () => {
    const { project, renderer } = await twoCards();
    const global = shown('global');
    const made = fakes.made.length;
    renderer.sync(project, scenesOf({ global: 5, country: 1 }));
    await until(() => renderer.scenesPrepared, { what: 'the new view' });
    await renderer.draw(1, how);
    // The same view, not made again nor let go.
    expect(shown('global')).toBe(global);
    expect(global?.destroyed).toBe(false);
    expect(fakes.made.slice(made).map((view) => view.style)).not.toContain('global');
  });

  it('show the card’s old view while its new one is made, then the new one', async () => {
    const { project, renderer } = await twoCards();
    const old = shown('country');
    fakes.hold = true;
    renderer.sync(project, scenesOf({ global: 5, country: 1 }));
    await nextTurn();
    // Frames drawn meanwhile (the video may be playing) still show the card.
    await renderer.draw(1, how);
    await renderer.draw(2, how);
    expect(shown('country')).toBe(old);
    expect(old?.destroyed).toBe(false);
    // The new view is made: it takes the old one's place, which is let go.
    const pending = fakes.made.find((view) => view.style === 'country' && view.rank === 1);
    expect(pending).toBeDefined();
    pending?.finish();
    await until(() => renderer.scenesPrepared, { what: 'the new view' });
    await renderer.draw(3, how);
    expect(shown('country')?.rank).toBe(1);
    expect(old?.destroyed).toBe(true);
  });

  it('do not make the rest of the picture again when the data of the other boards says the same', async () => {
    const { project, renderer } = await twoCards();
    const plans = fakes.plans.length;
    renderer.sync(project, scenesOf({ global: 5, country: 1 }));
    await until(() => renderer.scenesPrepared, { what: 'the new view' });
    await renderer.draw(1, how);
    expect(shown('country')?.rank).toBe(1);
    // The new view is taken in place: the parts and the failure effects are not made again.
    expect(fakes.plans.length).toBe(plans);
  });
});
