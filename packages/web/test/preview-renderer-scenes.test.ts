/**
 * The preview's renderer when the scene data is made again (a card's board answered late): only
 * the card whose own data changed gets a new view, and it shows its old one until the new one is
 * made. The plan, the games and the views are fakes; the views say what data they were made from.
 */
import { PerPlay } from '@ord/core/edit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTurn, until } from '../../../test-support/timing.ts';

/** A card clip of the fake time lines. */
interface Card {
  readonly id: string;
  readonly style: string;
  readonly player?: { readonly name: string };
}

type Held = ReadonlyMap<string, { view: unknown; own: unknown }>;

/** A view of a card: the data it was made from, and whether it was let go. */
interface FakeView {
  readonly style: string;
  readonly rank: number;
  destroyed: boolean;
  layout(): void;
  loadPictures(): Promise<void>;
  destroy(): void;
}

const fakes = vi.hoisted(() => ({
  /** The views asked for, in order, with the hand that finishes each (held ones wait for it). */
  made: [] as { style: string; rank: number; view: unknown; finish: () => void }[],
  /** Whether the views asked for from now on wait for their `finish`. */
  hold: false,
  /** Whether the views asked for from now on cannot be made. */
  fail: false,
  /** The views each plan made so far draws its cards with, by the card's look key, and its data. */
  plans: [] as {
    scenes: ReadonlyMap<string, unknown>;
    data: unknown;
    held: ReadonlyMap<string, { view: unknown; own: unknown }>;
  }[],
  /** What happened to the pictures in use, the plans and the frames, in order. */
  log: [] as string[],
  /** What the pictures of the views asked for from now on wait for. */
  pictures: Promise.resolve(),
  /** The shapes the boards of the cards were asked in, in order. */
  shapes: [] as unknown[],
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
    data: unknown;
    held: Held;
    resolvedRects = new Map();
    constructor(
      _input: unknown,
      project: { scenes: ReadonlyMap<string, unknown>; sceneData: unknown; heldScenes: Held },
    ) {
      this.scenes = project.scenes;
      this.data = project.sceneData;
      this.held = project.heldScenes;
      fakes.plans.push(this);
    }
    setTimeline(): void {}
    setScenes(scenes: ReadonlyMap<string, unknown>, data: unknown, held: Held): void {
      this.scenes = scenes;
      this.data = data;
      this.held = held;
    }
    warmScenes(): void {}
    planAt() {
      return { layers: [] };
    }
    async render() {
      fakes.log.push('a frame drawn');
      return true;
    }
    textLines() {
      return null;
    }
    dispose(): void {
      fakes.log.push('the parts let go');
    }
  },
}));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    readonly host: unknown;
    constructor(host: unknown) {
      this.host = host;
    }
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
vi.mock('../src/render/media/asset-media.ts', () => ({
  windowAssetMedia: () => ({
    keepPictures: () => {
      fakes.log.push('the pictures kept');
      return () => fakes.log.push('the pictures let go');
    },
  }),
}));
vi.mock('../src/render/media/media-memory.ts', () => ({ mediaMemory: { reserve: () => {} } }));
vi.mock('../src/scenes/own-covers.ts', () => ({ withOwnCovers: async (data: unknown) => data }));
vi.mock('../src/scenes/create-scene-view.ts', () => ({
  scenePackOf: () => null,
  createSceneView: (
    look: { styleId: string },
    _shape: string,
    { data }: { data: { rank: number } },
  ) =>
    new Promise<FakeView>((resolve, reject) => {
      const view: FakeView = {
        style: look.styleId,
        rank: data.rank,
        destroyed: false,
        layout: () => {},
        loadPictures: () => fakes.pictures,
        destroy: () => {
          view.destroyed = true;
        },
      };
      const finish = fakes.fail
        ? () => reject(new Error('The card cannot be drawn.'))
        : () => resolve(view);
      fakes.made.push({ style: look.styleId, rank: data.rank, view, finish });
      if (!fakes.hold) finish();
    }),
}));
// A card's style is its look, and names the board it ranks the play among.
vi.mock('../src/studio/preview/card-looks.ts', () => ({
  cardLooks: (timeline: { cards: Card[]; own?: object }) =>
    new Map(
      timeline.cards.map(({ style }) => [
        `look-${style}`,
        {
          kind: 'results',
          look: { styleId: style, options: {}, theme: null },
          own: timeline.own ?? {},
          cards: timeline.cards.filter((card) => card.style === style),
        },
      ]),
    ),
}));
vi.mock('@ord/core', async (original) => ({
  ...(await original<typeof import('@ord/core')>()),
  boardQueryOf: (_styles: unknown, choice: { styleId: string; shape: unknown }) => {
    fakes.shapes.push(choice.shape);
    return { board: choice.styleId };
  },
  sceneDataForCard: (data: unknown) => data,
}));
vi.mock('@ord/core/edit', async (original) => ({
  ...(await original<typeof import('@ord/core/edit')>()),
  cardLookKey: (card: object) => JSON.stringify(card),
  clipLayers: () => [],
  skinEnvironmentOf: () => ({}),
  skinEnvironmentsOf: () => ({ drawn: [], elementsOnly: [] }),
  skinEnvironmentKey: () => '',
}));

const { PreviewRenderer } = await import('../src/studio/preview/preview-renderer.ts');
const { UndrawnLog } = await import('../src/render/pack/undrawn.ts');
type Scenes = import('../src/studio/preview/preview-renderer.ts').PreviewScenes;
type Project = import('../src/studio/preview/preview-renderer.ts').PreviewProject;

const LINEAGE = {};
const RESULTS = new PerPlay({});

/** A project with a card ranked among each of the boards `styles` name; a clip is named by its style. */
function projectOf(...styles: string[]): Project {
  return withCards(Object.fromEntries(styles.map((style) => [style, style])));
}

/** A project with the cards `cards`: the style of each by its clip's id. */
function withCards(cards: Record<string, string>, lineage: object = LINEAGE): Project {
  return {
    timeline: { cards: Object.entries(cards).map(([id, style]) => ({ id, style })) },
    lineage,
    assets: [],
    absent: new Set(),
    offline: new Map(),
    results: RESULTS,
  } as unknown as Project;
}

/**
 * Scene data as the studio makes it, the play's place on each board as `ranks` says: each made
 * anew (as the data made again after a board changed is), whether the place changed or not.
 */
function scenesOf(ranks: Record<string, number>, defaultRank = 0): Scenes {
  const made = new Map<string, unknown>();
  return {
    data: { rank: defaultRank } as never,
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

async function rendererOf(project: Project, undrawn?: InstanceType<typeof UndrawnLog>) {
  return PreviewRenderer.create({
    container: {} as HTMLElement,
    plays: new PerPlay({
      play: {} as never,
      widgets: { sources: null },
      facts: {} as never,
      look: {} as never,
    }),
    size: { width: 1280, height: 720 },
    fps: 60,
    motionBlur: { enabled: false, frames: 1, shutter: 1 },
    project,
    undrawn,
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
  fakes.fail = false;
  fakes.pictures = Promise.resolve();
  fakes.log.length = 0;
  fakes.shapes.length = 0;
  vi.restoreAllMocks();
});

describe('the boards of the cards of the preview', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'are asked in the shape of a %s video',
    async (shape) => {
      const project = withCards({ a: 'global' });
      const shaped = { ...project, timeline: { ...project.timeline, shape } } as Project;
      const renderer = await rendererOf(shaped);
      renderer.sync(shaped, scenesOf({}));
      await renderer.draw(0, how);
      await until(() => renderer.scenesPrepared, { what: 'the first view' });
      expect(fakes.shapes.length).toBeGreaterThan(0);
      expect(new Set(fakes.shapes)).toEqual(new Set([shape]));
    },
  );
});

describe('what the preview could not draw', () => {
  const clip = { id: 'a' } as never;
  const failure = { styleId: 'example:combo.heavy', reason: 'it draws too much' };

  it('is kept while the project is the one it was, and forgotten once another is drawn', async () => {
    const undrawn = new UndrawnLog();
    const project = projectOf('global');
    const renderer = await rendererOf(project, undrawn);
    await renderer.draw(0, how);
    undrawn.note('a', 100, failure);
    renderer.sync(project, null);
    await renderer.draw(1, how);
    expect(undrawn.of(clip)).toBeDefined();
    renderer.sync(projectOf('global'), null);
    await renderer.draw(2, how);
    expect(undrawn.of(clip)).toBeUndefined();
  });

  it('stays through a draw that was abandoned', async () => {
    const undrawn = new UndrawnLog();
    const renderer = await rendererOf(projectOf('global'), undrawn);
    await renderer.draw(0, how);
    undrawn.note('a', 100, failure);
    renderer.sync(projectOf('global'), null);
    await renderer.draw(1, { ...how, abandon: () => true });
    expect(undrawn.of(clip)).toBeDefined();
  });

  it('stays for a card while the view of its new look is made', async () => {
    const undrawn = new UndrawnLog();
    const scenes = scenesOf({});
    const renderer = await rendererOf(withCards({ a: 'global' }), undrawn);
    renderer.sync(withCards({ a: 'global' }), scenes);
    await renderer.draw(0, how);
    await until(() => renderer.scenesPrepared, { what: 'the first view' });
    undrawn.note('a', 100, failure);
    fakes.hold = true;
    renderer.sync(withCards({ a: 'country' }), scenes);
    await renderer.draw(1, how);
    expect(undrawn.of(clip)).toBeDefined();
    fakes.made.at(-1)!.finish();
    await until(() => shown('country') !== undefined, { what: 'the view of the new look' });
    await renderer.draw(1, how);
    expect(undrawn.of(clip)).toBeUndefined();
  });

  it('is drawn away from the cards once the view of a new look is there', async () => {
    const undrawn = new UndrawnLog();
    const scenes = scenesOf({});
    const renderer = await rendererOf(withCards({ a: 'global' }), undrawn);
    const redraw = vi.fn();
    renderer.onViews = redraw;
    renderer.sync(withCards({ a: 'global' }), scenes);
    await renderer.draw(0, how);
    await until(() => renderer.scenesPrepared, { what: 'the first view' });
    expect(redraw).not.toHaveBeenCalled();
    undrawn.note('a', 100, failure);
    fakes.hold = true;
    renderer.sync(withCards({ a: 'country' }), scenes);
    await renderer.draw(1, how);
    fakes.made.at(-1)!.finish();
    await until(() => shown('country') !== undefined, { what: 'the view of the new look' });
    expect(redraw).toHaveBeenCalledTimes(1);
    await renderer.draw(1, how);
    expect(undrawn.of(clip)).toBeUndefined();
  });

  it('is forgotten for a card, and no other, when the view of its new data is there', async () => {
    const undrawn = new UndrawnLog();
    const project = projectOf('global', 'country');
    const renderer = await rendererOf(project, undrawn);
    renderer.sync(project, scenesOf({ global: 5, country: 2 }));
    await renderer.draw(0, how);
    await until(() => renderer.scenesPrepared, { what: 'the first views' });
    fakes.hold = true;
    renderer.sync(project, scenesOf({ global: 6, country: 2 }));
    await renderer.draw(1, how);
    undrawn.note('global', 100, failure);
    undrawn.note('country', 100, failure);
    fakes.made.at(-1)!.finish();
    await until(() => shown('global')?.rank === 6, { what: 'the view of the new data' });
    await renderer.draw(2, how);
    expect(undrawn.of({ id: 'global' })).toBeUndefined();
    expect(undrawn.of({ id: 'country' })).toBeDefined();
  });

  it('is forgotten by the renderer made for another replay', async () => {
    const undrawn = new UndrawnLog();
    const before = await rendererOf(projectOf('global'), undrawn);
    await before.draw(0, how);
    undrawn.note('a', 100, failure);
    before.dispose();
    const after = await rendererOf(projectOf('global'), undrawn);
    await after.draw(0, how);
    expect(undrawn.of(clip)).toBeUndefined();
  });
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

  it('make a card again when its own beatmap values change, and not when they are the same', async () => {
    const { project, renderer } = await twoCards();
    const scenes = scenesOf({ global: 5, country: 2 });
    const typed = (favourites: number): Project => {
      const timeline = { ...project.timeline, own: { beatmap: { favourites } } };
      return { ...project, timeline } as unknown as Project;
    };
    const old = shown('global');
    renderer.sync(typed(1), scenes);
    await until(() => renderer.scenesPrepared, { what: 'the new views' });
    await renderer.draw(1, how);
    const made = shown('global');
    expect(made).not.toBe(old);
    renderer.sync(typed(1), scenes);
    await until(() => renderer.scenesPrepared, { what: 'the same views' });
    await renderer.draw(2, how);
    expect(shown('global')).toBe(made);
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
    // The new view is taken in place: the parts are not made again.
    expect(fakes.plans.length).toBe(plans);
  });

  it('keep the card’s old view on show when its new one cannot be made', async () => {
    const { project, renderer } = await twoCards();
    const old = shown('country');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.fail = true;
    renderer.sync(project, scenesOf({ global: 5, country: 1 }));
    await until(() => renderer.scenesPrepared, { what: 'the failed view' });
    await renderer.draw(1, how);
    await renderer.draw(2, how);
    // The card still shows its place as it was, not nothing.
    expect(shown('country')).toBe(old);
    expect(old?.destroyed).toBe(false);
    // The next sync tries again, and the view made then takes the old one's place.
    fakes.fail = false;
    renderer.sync(project, scenesOf({ global: 5, country: 1 }));
    await until(() => renderer.scenesPrepared, { what: 'the new view' });
    await renderer.draw(3, how);
    expect(shown('country')?.rank).toBe(1);
    expect(old?.destroyed).toBe(true);
  });

  it('take other data of the default board in place, without starting the picture over', async () => {
    const { project, renderer } = await twoCards();
    const plans = fakes.plans.length;
    const scenes = scenesOf({ global: 5, country: 1 }, 7);
    renderer.sync(project, scenes);
    await until(() => renderer.scenesPrepared, { what: 'the new view' });
    await renderer.draw(1, how);
    expect(shown('country')?.rank).toBe(1);
    // The same plan (its playbacks and their warm-up go on) draws the failure effect from the new data.
    expect(fakes.plans.length).toBe(plans);
    expect(fakes.plans.at(-1)?.data).toEqual([scenes.data]);
  });

  it('let go of a view made for a card that was taken away while it was made', async () => {
    const { project, renderer } = await twoCards();
    const scenes = scenesOf({ global: 5, country: 2, club: 3 });
    fakes.hold = true;
    renderer.sync(projectOf('global', 'country', 'club'), scenes);
    await renderer.draw(1, how);
    const club = fakes.made.find((view) => view.style === 'club');
    expect(club).toBeDefined();
    // The card is taken away before its view is made.
    renderer.sync(project, scenes);
    await renderer.draw(2, how);
    club?.finish();
    await until(() => renderer.scenesPrepared, { what: 'the view of the card taken away' });
    expect((club?.view as FakeView | undefined)?.destroyed).toBe(true);
    expect(shown('global')?.destroyed).toBe(false);
    expect(shown('country')?.destroyed).toBe(false);
  });
});

describe('the cards of the preview when a card is given another look', () => {
  const SCENES = scenesOf({});
  /** What the card clip `id` of style `style` is drawn with now. */
  const drawn = (id: string, style: string): FakeView | undefined =>
    shown(style) ?? (fakes.plans.at(-1)?.held.get(id)?.view as FakeView | undefined);

  /** A renderer that draws `project`, with its views made; those asked for after it wait. */
  async function drawing(project: Project) {
    const renderer = await rendererOf(project);
    const draw = async (next: Project): Promise<void> => {
      renderer.sync(next, SCENES);
      await renderer.draw(0, how);
    };
    await draw(project);
    await until(() => renderer.scenesPrepared, { what: 'the first views' });
    fakes.hold = true;
    const finish = async (style: string): Promise<void> => {
      fakes.made.findLast((view) => view.style === style)!.finish();
      await until(() => shown(style) !== undefined, { what: `the view of ${style}` });
    };
    return { renderer, draw, finish };
  }

  it('show the view they had until the new one is made, and make nothing else again', async () => {
    const { draw, finish } = await drawing(withCards({ a: 'one', b: 'two' }));
    const [before, other] = [shown('one'), shown('two')];
    const plans = fakes.plans.length;
    await draw(withCards({ a: 'red', b: 'two' }));
    expect(drawn('a', 'red')).toBe(before);
    // Edited again before the view of the first edit is there.
    await draw(withCards({ a: 'blue', b: 'two' }));
    expect(drawn('a', 'blue')).toBe(before);
    expect(before?.destroyed).toBe(false);
    await finish('blue');
    expect(drawn('a', 'blue')?.style).toBe('blue');
    expect(before?.destroyed).toBe(true);
    expect(shown('two')).toBe(other);
    expect(fakes.plans.length).toBe(plans);
  });

  it('leave the other card of the look they had as it was', async () => {
    const { draw, finish } = await drawing(withCards({ a: 'one', b: 'one' }));
    const both = shown('one');
    await draw(withCards({ a: 'red', b: 'one' }));
    expect(drawn('a', 'red')).toBe(both);
    expect(drawn('b', 'one')).toBe(both);
    await finish('red');
    expect(shown('one')).toBe(both);
    expect(both?.destroyed).toBe(false);
  });

  it('show each the view it had when several are given one look', async () => {
    const { draw } = await drawing(withCards({ a: 'one', b: 'two' }));
    const [first, second] = [shown('one'), shown('two')];
    await draw(withCards({ a: 'red', b: 'red' }));
    expect(drawn('a', 'red')).toBe(first);
    expect(drawn('b', 'red')).toBe(second);
  });

  it('show the view of the look an undo gives back', async () => {
    const { draw, finish } = await drawing(withCards({ a: 'one' }));
    await draw(withCards({ a: 'red' }));
    await finish('red');
    await draw(withCards({ a: 'one' }));
    await finish('one');
    expect(drawn('a', 'one')?.style).toBe('one');
    expect(fakes.plans.at(-1)?.held.size).toBe(0);
  });

  it('show a half cut meanwhile as the card it was cut from', async () => {
    const { draw } = await drawing(withCards({ a: 'one' }));
    const before = shown('one');
    await draw(withCards({ a: 'red' }));
    await draw(withCards({ a: 'red', cut: 'red' }));
    expect(drawn('cut', 'red')).toBe(before);
  });

  it('show no view of a card that was deleted, nor of another project', async () => {
    const { draw } = await drawing(withCards({ a: 'one', b: 'two' }));
    const gone = shown('one');
    await draw(withCards({ b: 'red' }));
    expect(gone?.destroyed).toBe(true);
    await draw(withCards({ a: 'red', b: 'red' }, {}));
    expect(drawn('a', 'red')).toBeUndefined();
    expect(drawn('b', 'red')).toBeUndefined();
  });

  it('go on showing the values they had with the view they had', async () => {
    const named = (style: string, name: string): Project => {
      const project = withCards({});
      const cards = [{ id: 'a', style, player: { name } }];
      return { ...project, timeline: { cards } } as unknown as Project;
    };
    const { draw } = await drawing(named('one', 'Before'));
    await draw(named('red', 'After'));
    expect(fakes.plans.at(-1)?.held.get('a')?.own).toEqual({ player: { name: 'Before' } });
    // Changed again meanwhile: still what the view shows.
    await draw(named('blue', 'Later'));
    expect(fakes.plans.at(-1)?.held.get('a')?.own).toEqual({ player: { name: 'Before' } });
  });

  it('let go of a view whose pictures cannot be loaded, and go on as they were', async () => {
    const { draw, renderer } = await drawing(withCards({ a: 'one' }));
    const before = shown('one');
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fakes.pictures = Promise.reject(new Error('The pictures cannot be loaded.'));
    fakes.hold = false;
    await draw(withCards({ a: 'red' }));
    await until(() => renderer.scenesPrepared, { what: 'the end of the failed view' });
    expect(said).toHaveBeenCalledTimes(1);
    expect((fakes.made.at(-1)!.view as FakeView).destroyed).toBe(true);
    expect(drawn('a', 'red')).toBe(before);
  });

  it('show the new view only once its pictures are loaded', async () => {
    const { draw } = await drawing(withCards({ a: 'one' }));
    const before = shown('one');
    let load = (): void => {};
    fakes.pictures = new Promise((resolve) => {
      load = resolve;
    });
    fakes.hold = false;
    await draw(withCards({ a: 'red' }));
    await nextTurn();
    expect(drawn('a', 'red')).toBe(before);
    load();
    await until(() => shown('red') !== undefined, { what: 'the view with its pictures' });
  });
});

describe('the pictures of the preview when everything it draws with is made again', () => {
  it('stay loaded until a frame is drawn with the new parts', async () => {
    const { project, renderer } = await twoCards();
    await renderer.draw(1, how);
    fakes.log.length = 0;
    renderer.sync(
      { ...project, results: new PerPlay({}) } as Project,
      scenesOf({ global: 5, country: 2 }),
    );
    await renderer.draw(2, how);
    expect(fakes.log).toEqual([
      'the pictures kept',
      'the parts let go',
      'a frame drawn',
      'the pictures let go',
    ]);
  });
});
