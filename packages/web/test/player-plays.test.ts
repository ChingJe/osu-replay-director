/**
 * What the player draws each moment of the replay with: the skin, the cursor and the 300s of the
 * playfield clip that plays that moment, over the background clip that covers it, and the first
 * drawn clip's look where no clip plays. The renderers of the skins are the studio preview's
 * `PlayGames` (a fake here: the renderers need a GPU, the end-to-end tests draw with them).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { applyEdit, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook, SkinEnvironment } from '@ord/core/edit';
import { PlayerPlays } from '../src/play/player-plays.ts';
import type { GameRenderer } from '../src/render/renderer.ts';
import type { PlayRoute } from '../src/render/play-route.ts';
import { editContext, loadProject } from './project-fixtures.ts';

const hoisted = vi.hoisted(() => ({
  ensured: [] as string[][],
  /** The skins asked for only for their pictures (skin elements'), asked with each of `ensured`. */
  ensuredPictures: [] as string[][],
  /** The skins whose renderer is loaded (the host's is always). */
  loaded: new Set<string>(['builtin:clean']),
  disposed: 0,
  /** The `onProblem` the fake `PlayGames` was made with. */
  problem: null as ((message: string) => void) | null,
}));

vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    private readonly host: unknown;
    constructor(host: unknown, _environment: unknown, input: { onProblem?: (m: string) => void }) {
      this.host = host;
      hoisted.problem = input.onProblem ?? null;
    }
    of(look: PlayfieldLook): unknown {
      return hoisted.loaded.has(look.skinId) && look.skinId !== 'builtin:clean'
        ? { game: look.skinId }
        : this.host;
    }
    ready = (look: PlayfieldLook): boolean => hoisted.loaded.has(look.skinId);
    get extraBytes(): number {
      return 0;
    }
    get size(): number {
      return hoisted.loaded.size;
    }
    async ensure(
      environments: SkinEnvironment[],
      elementsOnly: SkinEnvironment[] = [],
    ): Promise<boolean> {
      hoisted.ensured.push(environments.map((env) => env.skinId));
      hoisted.ensuredPictures.push(elementsOnly.map((env) => env.skinId));
      return true;
    }
    dispose(): void {
      hoisted.disposed++;
    }
  },
}));
vi.mock('../src/render/media/media-memory.ts', () => ({ mediaMemory: { reserve: () => {} } }));

const ENVIRONMENT: SkinEnvironment = {
  skinId: 'builtin:clean',
  ignoreBeatmapSkin: false,
  ignoreBeatmapColours: false,
};

/** A new project's time line cut in two playfield clips: the first Clean, the second Flat with its own cursor. */
function twoClips(): { timeline: EditTimeline; split: number } {
  const project = loadProject('k', builtinSceneLooks());
  const [clip] = playfieldClipsOf(project.timeline);
  const split = clip!.inPoint + 3000;
  const cut = applyEdit(
    project.timeline,
    { op: 'split', clips: [clip!.id], at: clip!.start + 3000, alone: true },
    editContext(),
  );
  if (!cut.ok) throw new Error(cut.reason);
  const [, second] = playfieldClipsOf(cut.timeline);
  const set = applyEdit(
    cut.timeline,
    {
      op: 'setPlayfieldLook',
      clips: [second!.id],
      patch: { skinId: 'builtin:flat', cursorSize: 1.5, hideHit300: false },
    },
    editContext(),
  );
  if (!set.ok) throw new Error(set.reason);
  return { timeline: set.timeline, split };
}

/** Lets the promises already queued (the list of skins, the loads it starts) run; no time is waited. */
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function plays(
  timeline: () => EditTimeline | null,
  skins: ReadonlySet<string> | null = null,
  onProblem: (message: string) => void = () => {},
) {
  let routing: ((time: number) => PlayRoute | null) | null = null;
  const host = {
    setPlayRouting: vi.fn((next: typeof routing) => {
      routing = next;
    }),
    setFailurePlay: vi.fn(),
  } as unknown as GameRenderer;
  const onSkins = vi.fn();
  const made = new PlayerPlays(host, {
    container: {} as HTMLElement,
    play: {} as never,
    hostEnvironment: ENVIRONMENT,
    timeline,
    skins: async () => skins,
    onProblem,
    onSkins,
  });
  return {
    host,
    made,
    onSkins,
    route: (time: number): PlayRoute => routing!(time)!,
    routing: () => routing,
  };
}

beforeEach(() => {
  hoisted.ensured.length = 0;
  hoisted.ensuredPictures.length = 0;
  hoisted.loaded = new Set(['builtin:clean', 'builtin:flat']);
  hoisted.disposed = 0;
});

describe('the player drawing the project', () => {
  it('draws the host’s skin in the first clip and the other skin, with its own cursor, in the second', () => {
    const { timeline, split } = twoClips();
    const { route, host } = plays(() => timeline);
    const [a, b] = playfieldClipsOf(timeline);
    const inFirst = route(a!.inPoint + 500);
    expect(inFirst.game).toBeNull();
    expect(inFirst.look).toEqual({ cursorSize: 1, automaticCursorSize: false, hideHit300: true });
    const inSecond = route(split + 500);
    expect(inSecond.game).toEqual({ game: 'builtin:flat' });
    expect(inSecond.look).toEqual({
      cursorSize: 1.5,
      automaticCursorSize: false,
      hideHit300: false,
    });
    // The cut belongs to the clip that starts there.
    expect(route(b!.inPoint).game).toEqual({ game: 'builtin:flat' });
    expect(route(b!.inPoint - 1).game).toBeNull();
    expect(host.setPlayRouting).toHaveBeenCalledTimes(1);
  });

  it('draws the first drawn clip’s look where no clip plays the moment', () => {
    const { timeline } = twoClips();
    const { route } = plays(() => timeline);
    const last = playfieldClipsOf(timeline).at(-1)!;
    // The second clip has a cursor of 1.5: the moments after it are the first clip's, not its.
    expect(route(last.outPoint + 5000).game).toBeNull();
    expect(route(last.outPoint + 5000).look.cursorSize).toBe(1);
    expect(route(-5000).look.cursorSize).toBe(1);
    expect(route(-5000).look.hideHit300).toBe(true);
  });

  it('draws the host’s skin until the skin of a clip is loaded', () => {
    hoisted.loaded = new Set(['builtin:clean']);
    const { timeline, split } = twoClips();
    const { route } = plays(() => timeline);
    // Its look (the cursor) is the clip’s already.
    const waiting = route(split + 500);
    expect(waiting.game).toBeNull();
    expect(waiting.look.cursorSize).toBe(1.5);
  });

  it('takes the dimming and blur of the background clip that covers the moment', () => {
    const { timeline, split } = twoClips();
    const dimmed: EditTimeline = {
      ...timeline,
      video: timeline.video.map((track) => ({
        ...track,
        clips: track.clips.map((clip) =>
          clip.kind === 'background' ? { ...clip, dim: 0.37, blur: 5 } : clip,
        ),
      })),
    };
    const { route } = plays(() => dimmed);
    expect(route(split + 500).background).toEqual({ dim: 0.37, blur: 5 });
    expect(route(split - 500).background).toEqual({ dim: 0.37, blur: 5 });
  });

  it('loads the skins the project’s clips draw with, and only those, each time it is told to follow', async () => {
    const { timeline } = twoClips();
    const { made } = plays(() => timeline);
    made.follow();
    made.follow();
    await settle();
    // Asked once for the same set of environments.
    expect(hoisted.ensured).toEqual([['builtin:clean', 'builtin:flat']]);
  });

  it('loads the skins of the skin elements and of the failure effect too, as the core counts them', async () => {
    const { timeline } = twoClips();
    const withOthers = structuredClone(timeline) as EditTimeline;
    // A score counter in the skin of Neon, and a failure effect that is Arcade at another cursor.
    const score = withOthers.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.styleId === 'builtin:score.skin');
    if (score?.kind !== 'element') throw new Error('no skin score');
    score.skinId = 'builtin:neon';
    score.ignoreBeatmapSkin = false;
    withOthers.video[0]!.clips.push({
      kind: 'fail',
      id: 'fail',
      start: 40_000,
      disabled: false,
      look: { ...playfieldClipsOf(timeline)[0]!.look, skinId: 'builtin:arcade', cursorSize: 2 },
    } as never);
    const { made } = plays(() => withOthers);
    made.follow();
    await settle();
    // Neon is only the score's: its pictures are loaded, not a playfield renderer.
    expect(hoisted.ensured).toEqual([['builtin:clean', 'builtin:flat', 'builtin:arcade']]);
    expect(hoisted.ensuredPictures).toEqual([['builtin:neon']]);
  });

  it('tells the host to draw the failure’s play in the failure effect’s own skin and cursor', () => {
    hoisted.loaded = new Set(['builtin:clean', 'builtin:arcade']);
    const { timeline } = twoClips();
    const failing = structuredClone(timeline) as EditTimeline;
    failing.video[0]!.clips.push({
      kind: 'fail',
      id: 'fail',
      start: 40_000,
      disabled: false,
      look: { ...playfieldClipsOf(timeline)[0]!.look, skinId: 'builtin:arcade', cursorSize: 2 },
    } as never);
    const { made, host } = plays(() => failing);
    made.follow();
    expect(host.setFailurePlay).toHaveBeenLastCalledWith({
      game: { game: 'builtin:arcade' },
      look: { cursorSize: 2, automaticCursorSize: false, hideHit300: true },
    });
    // The effect has the first skin: the host draws it, with the effect's own cursor.
    (failing.video[0]!.clips.at(-1) as unknown as { look: unknown }).look = {
      ...playfieldClipsOf(timeline)[0]!.look,
      cursorSize: 3,
    } as never;
    made.follow();
    expect(host.setFailurePlay).toHaveBeenLastCalledWith({
      game: null,
      look: { cursorSize: 3, automaticCursorSize: false, hideHit300: true },
    });
    // No failure effect: the routing's look stands.
    const none = plays(() => timeline);
    none.made.follow();
    expect(none.host.setFailurePlay).toHaveBeenLastCalledWith(null);
  });

  it('takes its renderers down with it, and the host’s routing', () => {
    const { timeline } = twoClips();
    const { made, host } = plays(() => timeline);
    made.dispose();
    expect(hoisted.disposed).toBe(1);
    expect(host.setPlayRouting).toHaveBeenLastCalledWith(null);
    made.dispose();
    expect(hoisted.disposed).toBe(1);
  });

  it('does not ask for a skin the library lacks (the studio’s opening repairs it, with a warning)', async () => {
    const { timeline } = twoClips();
    const { made } = plays(() => timeline, new Set(['builtin:clean']));
    made.follow();
    await settle();
    expect(hoisted.ensured).toEqual([['builtin:clean']]);
  });

  it('does not ask for the pictures of a skin the library lacks either', async () => {
    const { timeline } = twoClips();
    const withScore = structuredClone(timeline) as EditTimeline;
    const score = withScore.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.styleId === 'builtin:score.skin');
    if (score?.kind !== 'element') throw new Error('no skin score');
    score.skinId = 'builtin:neon';
    score.ignoreBeatmapSkin = false;
    const { made } = plays(() => withScore, new Set(['builtin:clean', 'builtin:flat']));
    made.follow();
    await settle();
    expect(hoisted.ensuredPictures).toEqual([[]]);
  });

  it('tells a skin that could not be loaded once, whatever else changes', () => {
    const { timeline } = twoClips();
    const told = vi.fn();
    plays(() => timeline, null, told);
    hoisted.problem!('The skin “imported:A” could not be loaded.');
    hoisted.problem!('The skin “imported:A” could not be loaded.');
    hoisted.problem!('The skin “imported:B” could not be loaded.');
    expect(told.mock.calls.map(([message]) => message)).toEqual([
      'The skin “imported:A” could not be loaded.',
      'The skin “imported:B” could not be loaded.',
    ]);
  });

  it('routes nothing before there is a project', async () => {
    const { routing, made } = plays(() => null);
    expect(routing()!(1000)).toBeNull();
    made.follow();
    await settle();
    expect(hoisted.ensured).toEqual([]);
  });
});
