/**
 * The player asks how to draw the play for every frame it shows, so the routing must make nothing
 * while the answer stays the same: the same route object for every moment of a clip, a new one
 * only when the skin, the cursor, the 300s or the background it says changes. The renderers are
 * fakes here (they need a GPU; the end-to-end tests draw with them).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { applyEdit, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook, SkinEnvironment } from '@ord/core/edit';
import { PlayerPlays } from '../src/play/player-plays.ts';
import type { GameRenderer } from '../src/render/renderer.ts';
import type { PlayRoute } from '../src/render/play-route.ts';
import { editContext, loadProject } from './project-fixtures.ts';

const hoisted = vi.hoisted(() => ({ loaded: new Set<string>(['builtin:clean', 'builtin:flat']) }));

vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    private readonly host: unknown;
    private readonly games = new Map<string, unknown>();
    constructor(host: unknown) {
      this.host = host;
    }
    /** One renderer for each loaded skin, the same object each time (as the real set keeps them). */
    of(look: PlayfieldLook): unknown {
      if (!hoisted.loaded.has(look.skinId) || look.skinId === 'builtin:clean') return this.host;
      let game = this.games.get(look.skinId);
      if (game === undefined) {
        game = { game: look.skinId };
        this.games.set(look.skinId, game);
      }
      return game;
    }
    get extraBytes(): number {
      return 0;
    }
    async ensure(): Promise<boolean> {
      return false;
    }
    dispose(): void {}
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

/** The moment `ms` into the first clip. */
function intoFirst(timeline: EditTimeline, ms: number): number {
  return playfieldClipsOf(timeline)[0]!.inPoint + ms;
}

function routing(timeline: () => EditTimeline | null) {
  let route: ((time: number) => PlayRoute | null) | null = null;
  const host = {
    setPlayRouting: (next: typeof route) => {
      route = next;
    },
    setFailurePlay: () => {},
  } as unknown as GameRenderer;
  new PlayerPlays(host, {
    container: {} as HTMLElement,
    play: {} as never,
    hostEnvironment: ENVIRONMENT,
    timeline,
    skins: async () => null,
    onProblem: () => {},
    onSkins: () => {},
  });
  return (time: number): PlayRoute => route!(time)!;
}

beforeEach(() => {
  hoisted.loaded = new Set(['builtin:clean', 'builtin:flat']);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the route of each frame', () => {
  it('is the same object for every moment of a clip, and another where the next clip begins', () => {
    const { timeline, split } = twoClips();
    const route = routing(() => timeline);
    const at = (ms: number): number => intoFirst(timeline, ms);
    const first = route(at(500));
    expect(route(at(500))).toBe(first);
    expect(route(at(2999))).toBe(first);
    const second = route(split + 1);
    expect(second).not.toBe(first);
    expect(second.game).toEqual({ game: 'builtin:flat' });
    expect(route(split + 2500)).toBe(second);
    // Going back is the same picture as before, and changes the cursor again.
    expect(route(at(500))).toEqual(first);
    expect(route(at(500)).look.cursorSize).toBe(1);
  });

  it('is the same object for the same moment of the same time line', () => {
    const { timeline } = twoClips();
    const route = routing(() => timeline);
    const a = route(intoFirst(timeline, 1234));
    for (let i = 0; i < 50; i++) expect(route(intoFirst(timeline, 1234))).toBe(a);
  });

  it('is made again when what the time line says of the moment changes', () => {
    const { timeline } = twoClips();
    let current = timeline;
    const at = intoFirst(timeline, 500);
    const route = routing(() => current);
    const before = route(at);
    expect(route(at)).toBe(before);
    current = {
      ...timeline,
      video: timeline.video.map((track) => ({
        ...track,
        clips: track.clips.map((clip) =>
          clip.kind === 'background' ? { ...clip, dim: 0.11, blur: 3 } : clip,
        ),
      })),
    };
    const after = route(at);
    expect(after).not.toBe(before);
    expect(after.background).toEqual({ dim: 0.11, blur: 3 });
    expect(route(at)).toBe(after);
  });

  it('is made again when the skin of the clip is loaded', () => {
    hoisted.loaded = new Set(['builtin:clean']);
    const { timeline, split } = twoClips();
    const route = routing(() => timeline);
    const waiting = route(split + 500);
    expect(waiting.game).toBeNull();
    hoisted.loaded.add('builtin:flat');
    const loaded = route(split + 500);
    expect(loaded).not.toBe(waiting);
    expect(loaded.game).toEqual({ game: 'builtin:flat' });
  });

  it('makes no list while it stays the same', () => {
    const { timeline, split } = twoClips();
    const route = routing(() => timeline);
    // The first frame of each clip, then the steady state.
    // (The start is worked out first: finding it makes lists itself.)
    const start = intoFirst(timeline, 0);
    route(start + 500);
    route(split + 500);
    const lists = [
      vi.spyOn(Array.prototype, 'filter'),
      vi.spyOn(Array.prototype, 'map'),
      vi.spyOn(Array.prototype, 'flatMap'),
      vi.spyOn(Array.prototype, 'slice'),
    ];
    const json = vi.spyOn(JSON, 'stringify');
    for (let ms = 0; ms < 6000; ms += 16) route(start + ms);
    for (const spy of lists) expect(spy).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });
});
