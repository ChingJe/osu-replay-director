// The renderers of a video's plays, one for each skin environment: made when a clip first needs
// one, kept while some clip does, let go of when none does; the host's is never made or let go of
// here. The renderers themselves need a GPU (the e2e tests draw with them), so they are fakes.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLAYFIELD_SEED, skinEnvironmentOf } from '@ord/core/edit';
import type { PlayfieldLook, SkinEnvironment } from '@ord/core/edit';
import { PlayGames } from '../src/export/play-games.ts';
import { skinNames } from '../src/library/skin-name.ts';
import type { GameRenderer } from '../src/render/renderer.ts';
import { SkinLoans } from '../src/render/skin-loans.ts';
import type { LoadedSkin } from '../src/render/skin-loans.ts';

const hoisted = vi.hoisted(() => ({
  /** The skins loaded, in order, and the renderers made with them. */
  skinsLoaded: [] as string[],
  made: [] as { skinId: string; destroyed: boolean; resets: number[] }[],
  /** The skins loaded whole, for a renderer, and whether each was destroyed. */
  whole: [] as { skinId: string; destroyed: boolean }[],
  /** The skins loaded for their pictures only (no renderer), and whether each was destroyed. */
  pictures: [] as { skinId: string; destroyed: boolean }[],
  /** The sources uploaded to the GPU. */
  uploaded: [] as unknown[],
  /** A load that has not finished: the test finishes it. */
  held: new Map<string, () => void>(),
  failing: new Set<string>(),
}));

vi.mock('../src/playback/load.ts', () => ({
  loadPlaySkin: async (skinId: string, _set: unknown, look: SkinEnvironment) => {
    hoisted.skinsLoaded.push(skinId);
    const hold = hoisted.held.get(skinId);
    if (hold !== undefined) await new Promise<void>((resolve) => hoisted.held.set(skinId, resolve));
    if (hoisted.failing.has(skinId)) throw new Error(`no skin ${skinId}`);
    const skin = { name: skinId, ini: { of: skinId } };
    return { skin, skinId, ignoresBeatmapSkin: look.ignoreBeatmapSkin };
  },
}));
vi.mock('../src/render/skin-textures.ts', () => {
  const loads =
    (into: { skinId: string; destroyed: boolean }[], bytes: number) =>
    async (skin: { name: string }) => {
      const entry = { skinId: skin.name, destroyed: false };
      into.push(entry);
      return {
        sources: [{ skin: skin.name }],
        bytes,
        destroy: () => {
          expect(entry.destroyed).toBe(false);
          entry.destroyed = true;
        },
      };
    };
  // The pictures alone take 512 KiB, a whole skin 1 MiB.
  return {
    loadHudSkinTextures: loads(hoisted.pictures, 512 * 1024),
    loadSkinTextures: loads(hoisted.whole, 1024 * 1024),
  };
});
vi.mock('../src/render/hud/font.ts', () => ({ loadHudFont: async () => undefined }));
vi.mock('../src/export/plan-renderer.ts', () => ({
  createEnvironmentGame: async (
    _host: unknown,
    input: { look: PlayfieldLook; loaded: LoadedSkin; skins: SkinLoans },
  ) => {
    const { look, loaded, skins } = input;
    const entry = { skinId: look.skinId, destroyed: false, resets: [] as number[] };
    hoisted.made.push(entry);
    const token = `loaded-${hoisted.made.length}-${look.skinId}`;
    const textures = await skins.borrow(loaded, 'whole');
    return {
      skinId: look.skinId,
      skin: { token, textures },
      destroy: () => {
        entry.destroyed = true;
        textures.destroy();
      },
      resetShot: (index: number) => entry.resets.push(index),
    };
  },
}));

const HOST_ENV: SkinEnvironment = {
  skinId: 'builtin:clean',
  ignoreBeatmapSkin: false,
  ignoreBeatmapColours: false,
};
const env = (skinId: string, extra: Partial<SkinEnvironment> = {}): SkinEnvironment => ({
  ...HOST_ENV,
  skinId,
  ...extra,
});
const look = (skinId: string, extra: Partial<PlayfieldLook> = {}): PlayfieldLook => ({
  ...DEFAULT_PLAYFIELD_SEED.look,
  skinId,
  ...extra,
});

function games(
  onProblem?: (message: string, skinId: string) => void,
  skins: SkinLoans = new SkinLoans(),
) {
  const host = {
    host: true,
    skin: { token: 'host', textures: 'the host’s' },
    pixiRenderer: { texture: { initSource: (source: unknown) => hoisted.uploaded.push(source) } },
    destroy: vi.fn(),
    resetShot: vi.fn(),
  } as unknown as GameRenderer;
  const input = {
    container: {} as HTMLElement,
    play: { data: { manifest: {} }, rules: {} } as never,
    size: { width: 640, height: 360 },
    ...(onProblem === undefined ? {} : { onProblem }),
    skins,
  };
  return { host, skins, set: new PlayGames(host, HOST_ENV, input) };
}

beforeEach(() => {
  hoisted.skinsLoaded.length = 0;
  hoisted.made.length = 0;
  hoisted.pictures.length = 0;
  hoisted.whole.length = 0;
  hoisted.uploaded.length = 0;
  hoisted.held.clear();
  hoisted.failing.clear();
});

describe('the renderer of a look', () => {
  it('is the host’s for the host’s own environment, whatever the cursor and 300s say', () => {
    const { host, set } = games();
    expect(set.of(look('builtin:clean'))).toBe(host);
    expect(set.of(look('builtin:clean', { cursorSize: 2, hideHit300: false }))).toBe(host);
    expect(set.ready(look('builtin:clean'))).toBe(true);
  });

  it('is the host’s too while the environment is not loaded, and its own once it is', async () => {
    const { host, set } = games();
    expect(set.of(look('imported:a'))).toBe(host);
    expect(set.ready(look('imported:a'))).toBe(false);
    await set.ensure([env('imported:a')]);
    expect(set.ready(look('imported:a'))).toBe(true);
    expect(set.of(look('imported:a'))).not.toBe(host);
    // The same skin with the beatmap's skin left out is another environment.
    expect(set.of(look('imported:a', { ignoreBeatmapSkin: true }))).toBe(host);
  });
});

describe('the skin of an environment, for a HUD part', () => {
  it('is none for the host’s environment and for one that is not loaded: the host’s skin serves', async () => {
    const { set } = games();
    expect(set.skinOf(HOST_ENV)).toBeNull();
    expect(set.skinOf(env('imported:a'))).toBeNull();
  });

  it('is the loaded skin of the environment once it is, with another token each time it is loaded', async () => {
    const { set } = games();
    await set.ensure([env('imported:a')]);
    const first = set.skinOf(env('imported:a'));
    expect(first?.token).toContain('imported:a');
    // The same skin with the beatmap's skin left out is another environment, not loaded.
    expect(set.skinOf(env('imported:a', { ignoreBeatmapSkin: true }))).toBeNull();
    await set.ensure([]);
    expect(set.skinOf(env('imported:a'))).toBeNull();
    await set.ensure([env('imported:a')]);
    expect(set.skinOf(env('imported:a'))?.token).not.toBe(first?.token);
  });
});

describe('the renderers of two plays', () => {
  const destroyed = (list: readonly { skinId: string; destroyed: boolean }[]) =>
    list.map((entry) => [entry.skinId, entry.destroyed]);

  it('load the images of a skin both draw once, and let go of them after the last of the two', async () => {
    const { set: first, skins } = games();
    const { set: second } = games(undefined, skins);
    const both = env('imported:a');
    const ignoring = env('imported:a', { ignoreBeatmapSkin: true });
    await Promise.all([first.ensure([both]), second.ensure([both, ignoring])]);
    expect(hoisted.whole.map(({ skinId }) => skinId)).toEqual(['imported:a', 'imported:a']);
    expect(skins.bytes).toBe(2 * 1024 * 1024);
    await first.ensure([]);
    expect(hoisted.whole.some((entry) => entry.destroyed)).toBe(false);
    await second.ensure([ignoring]);
    expect(hoisted.whole.filter((entry) => entry.destroyed)).toHaveLength(1);
    second.dispose();
    expect(hoisted.whole.every((entry) => entry.destroyed)).toBe(true);
    expect(skins.size).toBe(0);
  });

  it.each(['first', 'second'])(
    'share the pictures elements draw, whichever goes: the %s',
    async (gone) => {
      const { set: first, skins } = games();
      const { set: second } = games(undefined, skins);
      await first.ensure([], [env('stable:a')]);
      await second.ensure([], [env('stable:a')]);
      expect(destroyed(hoisted.pictures)).toEqual([['stable:a', false]]);
      const [leaving, staying] = gone === 'first' ? [first, second] : [second, first];
      leaving.dispose();
      expect(destroyed(hoisted.pictures)).toEqual([['stable:a', false]]);
      expect(staying.skinOf(env('stable:a'))).not.toBeNull();
      staying.dispose();
      expect(destroyed(hoisted.pictures)).toEqual([['stable:a', true]]);
    },
  );

  it('hold one set of images for each skin drawn, whatever was changed, undone and changed again', async () => {
    const { set: first, skins } = games();
    const { set: second } = games(undefined, skins);
    const steps: [string[], string[]][] = [
      [['a'], ['a']],
      [['b'], ['a']],
      [['b'], ['b']],
      [['a'], ['b']],
      [[], ['a', 'b']],
      [['a', 'b'], []],
      [[], []],
    ];
    for (let round = 0; round < 20; round++) {
      const [one, two] = steps[round % steps.length]!;
      await Promise.all([
        first.ensure(one.map((name) => env(`imported:${name}`))),
        second.ensure(two.map((name) => env(`imported:${name}`))),
      ]);
      const wanted = new Set([...one, ...two]).size;
      expect(skins.size).toBe(wanted);
      expect(hoisted.whole.filter((entry) => !entry.destroyed)).toHaveLength(wanted);
      expect(hoisted.made.filter((entry) => !entry.destroyed)).toHaveLength(
        one.length + two.length,
      );
    }
  });
});

describe('ensure', () => {
  it('makes one renderer for each environment asked for, by its key, once however often it is asked', async () => {
    const { set } = games();
    expect(await set.ensure([env('imported:a'), env('imported:b')])).toBe(true);
    expect(hoisted.skinsLoaded).toEqual(['imported:a', 'imported:b']);
    expect(await set.ensure([env('imported:a'), env('imported:b')])).toBe(false);
    expect(await set.ensure([env('imported:b')])).toBe(true);
    expect(hoisted.skinsLoaded).toEqual(['imported:a', 'imported:b']);
    expect(set.size).toBe(2);
  });

  it('does not make the host’s environment again', async () => {
    const { set } = games();
    expect(await set.ensure([HOST_ENV])).toBe(false);
    expect(hoisted.skinsLoaded).toEqual([]);
    expect(set.size).toBe(1);
  });

  it('lets go of a renderer when no clip needs its environment, and keeps the host’s', async () => {
    const { host, set } = games();
    await set.ensure([env('imported:a'), env('imported:b')]);
    expect(await set.ensure([env('imported:b')])).toBe(true);
    expect(hoisted.made.map((entry) => [entry.skinId, entry.destroyed])).toEqual([
      ['imported:a', true],
      ['imported:b', false],
    ]);
    await set.ensure([]);
    expect(hoisted.made.every((entry) => entry.destroyed)).toBe(true);
    expect(host.destroy).not.toHaveBeenCalled();
    expect(set.of(look('imported:a'))).toBe(host);
    expect(set.size).toBe(1);
  });

  it('makes an environment again when it is needed again after it was let go of', async () => {
    const { set } = games();
    await set.ensure([env('imported:a')]);
    await set.ensure([]);
    await set.ensure([env('imported:a')]);
    expect(hoisted.skinsLoaded).toEqual(['imported:a', 'imported:a']);
    expect(hoisted.made.map((entry) => entry.destroyed)).toEqual([true, false]);
  });

  it('loads an environment once when it is asked for again while it loads', async () => {
    const { set } = games();
    hoisted.held.set('imported:slow', () => undefined);
    const first = set.ensure([env('imported:slow')]);
    const second = set.ensure([env('imported:slow')]);
    await Promise.resolve();
    hoisted.held.get('imported:slow')!();
    await Promise.all([first, second]);
    expect(hoisted.skinsLoaded).toEqual(['imported:slow']);
    expect(hoisted.made).toHaveLength(1);
  });

  it('lets go of what finished loading after no clip needed it any more', async () => {
    const { set } = games();
    hoisted.held.set('imported:late', () => undefined);
    const loading = set.ensure([env('imported:late')]);
    await Promise.resolve();
    await set.ensure([]);
    hoisted.held.get('imported:late')!();
    await loading;
    expect(hoisted.made.map((entry) => entry.destroyed)).toEqual([true]);
    expect(set.ready(look('imported:late'))).toBe(false);
  });

  it('tells why an environment could not be loaded, draws its plays in the host’s skin and does not try again until it is needed anew', async () => {
    const problems: string[] = [];
    const skins: string[] = [];
    const { host, set } = games((message, skinId) => {
      problems.push(message);
      skins.push(skinId);
    });
    hoisted.failing.add('imported:bad');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await set.ensure([env('imported:bad')]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toBe(
      'A skin of this video could not be loaded; its plays are drawn in another skin.',
    );
    expect(skins).toEqual(['imported:bad']);
    expect(set.of(look('imported:bad'))).toBe(host);
    await set.ensure([env('imported:bad')]);
    expect(hoisted.skinsLoaded).toEqual(['imported:bad']);
    // Not needed for a moment: forgotten, so a later need tries again.
    await set.ensure([]);
    hoisted.failing.clear();
    await set.ensure([env('imported:bad')]);
    expect(hoisted.skinsLoaded).toEqual(['imported:bad', 'imported:bad']);
    expect(set.ready(look('imported:bad'))).toBe(true);
  });
});

describe('a skin of the library that cannot be loaded', () => {
  it.each([
    ['its plays', (set: PlayGames, skin: SkinEnvironment) => set.ensure([skin])],
    ['its elements', (set: PlayGames, skin: SkinEnvironment) => set.ensure([], [skin])],
  ])('is told by its name, for %s', async (whose, ensure) => {
    const value = [{ id: 'imported:blue', name: 'Blue circles' }];
    vi.stubGlobal('window', { ord: { invoke: async () => ({ ok: true, value }) } });
    await skinNames();
    vi.unstubAllGlobals();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    hoisted.failing.add('imported:blue');
    const problems: string[] = [];
    await ensure(games((message) => problems.push(message)).set, env('imported:blue'));
    expect(problems).toEqual([
      `The skin “Blue circles” could not be loaded; ${whose} are drawn in another skin.`,
    ]);
  });
});

describe('the shots and the end', () => {
  it('forgets a shot’s cursor trail in every renderer, the host’s included', async () => {
    const { host, set } = games();
    await set.ensure([env('imported:a')]);
    set.resetShot(3);
    expect(host.resetShot).toHaveBeenCalledWith(3);
    expect(hoisted.made[0]!.resets).toEqual([3]);
  });

  it('lets go of every renderer but the host’s when disposed, and makes none after', async () => {
    const { host, set } = games();
    await set.ensure([env('imported:a')]);
    set.dispose();
    expect(hoisted.made[0]!.destroyed).toBe(true);
    expect(host.destroy).not.toHaveBeenCalled();
    expect(await set.ensure([env('imported:b')])).toBe(false);
    expect(hoisted.skinsLoaded).toEqual(['imported:a']);
  });

  it('knows the environment of a look the way the core does', () => {
    expect(skinEnvironmentOf(look('imported:a', { cursorSize: 2 }))).toEqual(env('imported:a'));
  });
});

describe('the memory the skins take', () => {
  it('counts the textures of the environments besides the host’s, and drops what is let go of', async () => {
    const { set, skins } = games();
    expect(skins.bytes).toBe(0);
    await set.ensure([HOST_ENV, env('imported:a'), env('imported:b')]);
    expect(skins.bytes).toBe(2 * 1024 * 1024);
    await set.ensure([HOST_ENV, env('imported:b')]);
    expect(skins.bytes).toBe(1024 * 1024);
    set.dispose();
    expect(skins.bytes).toBe(0);
  });
});

describe('asking for the renderer of a look every frame', () => {
  it('makes no key while the look and the loaded renderers stay the same', async () => {
    const { host, set } = games();
    const own = look('imported:a');
    const other = look('imported:b');
    expect(set.of(own)).toBe(host);
    expect(set.of(other)).toBe(host);
    const json = vi.spyOn(JSON, 'stringify');
    for (let frame = 0; frame < 200; frame++) {
      expect(set.of(own)).toBe(host);
      expect(set.of(other)).toBe(host);
    }
    expect(json).not.toHaveBeenCalled();
    json.mockRestore();
  });

  it('answers again when a renderer is loaded or let go of', async () => {
    const { host, set } = games();
    const asked = look('imported:a');
    expect(set.of(asked)).toBe(host);
    await set.ensure([env('imported:a')]);
    const loaded = set.of(asked);
    expect(loaded).not.toBe(host);
    expect(set.of(asked)).toBe(loaded);
    await set.ensure([]);
    expect(set.of(asked)).toBe(host);
    await set.ensure([env('imported:a')]);
    expect(set.of(asked)).not.toBe(loaded);
    set.dispose();
    expect(set.of(asked)).toBe(host);
  });

  it('answers by what the look says now when the look object is edited in place', async () => {
    const { host, set } = games();
    await set.ensure([env('imported:a')]);
    const edited = look('imported:a');
    const loaded = set.of(edited);
    expect(loaded).not.toBe(host);
    edited.ignoreBeatmapSkin = true;
    expect(set.of(edited)).toBe(host);
    edited.ignoreBeatmapSkin = false;
    expect(set.of(edited)).toBe(loaded);
    edited.skinId = 'builtin:clean';
    expect(set.of(edited)).toBe(host);
  });
});

describe('a skin only skin elements use', () => {
  it('loads the skin’s pictures and no renderer, and hands them to the parts', async () => {
    const { set } = games();
    expect(await set.ensure([], [env('imported:a')])).toBe(true);
    expect(hoisted.skinsLoaded).toEqual(['imported:a']);
    expect(hoisted.made).toEqual([]);
    expect(hoisted.pictures.map((entry) => entry.skinId)).toEqual(['imported:a']);
    expect(hoisted.uploaded).toEqual([{ skin: 'imported:a' }]);
    const skin = set.skinOf(env('imported:a'));
    expect(skin?.token).toMatch(/^skin-\d+$/);
    expect(skin?.ini).toEqual({ of: 'imported:a' });
    // No renderer: a play in that skin is still drawn by the host, and the count is of renderers.
    expect(set.ready(look('imported:a'))).toBe(false);
    expect(set.size).toBe(1);
    expect(set.imageSkins).toBe(1);
  });

  it('makes nothing for the host’s environment or one a renderer has, once however often it is asked', async () => {
    const { set } = games();
    await set.ensure([env('imported:a')], [HOST_ENV, env('imported:a')]);
    expect(hoisted.pictures).toEqual([]);
    expect(await set.ensure([env('imported:a')], [HOST_ENV, env('imported:a')])).toBe(false);
    await set.ensure([], [env('imported:b')]);
    expect(await set.ensure([], [env('imported:b')])).toBe(false);
    expect(hoisted.pictures.map((entry) => entry.skinId)).toEqual(['imported:b']);
  });

  it('lets go of the pictures when no element needs them, and again when disposed', async () => {
    const { set, skins } = games();
    await set.ensure([], [env('imported:a'), env('imported:b')]);
    expect(await set.ensure([], [env('imported:b')])).toBe(true);
    expect(hoisted.pictures.map((entry) => entry.destroyed)).toEqual([true, false]);
    expect(set.skinOf(env('imported:a'))).toBeNull();
    set.dispose();
    expect(hoisted.pictures.map((entry) => entry.destroyed)).toEqual([true, true]);
    expect(skins.bytes).toBe(0);
  });

  it('counts the pictures in the memory the skins take, far less than a renderer’s', async () => {
    const { set, skins } = games();
    await set.ensure([env('imported:a')], [env('imported:b')]);
    expect(skins.bytes).toBe(1024 * 1024 + 512 * 1024);
  });

  it('keeps the pictures while the renderer that replaces them loads, and lets go of them after the swap', async () => {
    const { set } = games();
    await set.ensure([], [env('imported:a')]);
    const pictures = set.skinOf(env('imported:a'));
    hoisted.held.set('imported:a', () => undefined);
    const swapping = set.ensure([env('imported:a')], []);
    await Promise.resolve();
    // Under way: the parts made with the pictures still draw with them, and nothing is destroyed.
    expect(set.skinOf(env('imported:a'))).toBe(pictures);
    expect(hoisted.pictures[0]!.destroyed).toBe(false);
    hoisted.held.get('imported:a')!();
    await swapping;
    expect(set.skinOf(env('imported:a'))?.token).toContain('loaded-');
    // The parts are made again from the renderer's skin before the pictures go.
    expect(hoisted.pictures[0]!.destroyed).toBe(false);
    await set.ensure([env('imported:a')], []);
    expect(hoisted.pictures[0]!.destroyed).toBe(true);
    expect(hoisted.made[0]!.destroyed).toBe(false);
  });

  it('keeps the renderer while the pictures that replace it load, and lets go of it after the swap', async () => {
    const { set } = games();
    await set.ensure([env('imported:a')], []);
    const rendered = set.skinOf(env('imported:a'));
    hoisted.held.set('imported:a', () => undefined);
    const swapping = set.ensure([], [env('imported:a')]);
    await Promise.resolve();
    expect(set.skinOf(env('imported:a'))).toBe(rendered);
    expect(hoisted.made[0]!.destroyed).toBe(false);
    hoisted.held.get('imported:a')!();
    await swapping;
    expect(set.skinOf(env('imported:a'))).not.toBe(rendered);
    expect(hoisted.made[0]!.destroyed).toBe(false);
    await set.ensure([], [env('imported:a')]);
    expect(hoisted.made[0]!.destroyed).toBe(true);
    expect(hoisted.pictures[0]!.destroyed).toBe(false);
    set.dispose();
    expect(hoisted.pictures[0]!.destroyed).toBe(true);
  });

  it('still loads and tells a skin as a renderer when its pictures failed', async () => {
    const skins: string[] = [];
    const { set } = games((_message, skinId) => skins.push(skinId));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    hoisted.failing.add('imported:bad');
    await set.ensure([], [env('imported:bad')]);
    expect(skins).toEqual(['imported:bad']);
    hoisted.failing.clear();
    await set.ensure([env('imported:bad')], []);
    expect(hoisted.made.map((entry) => entry.skinId)).toEqual(['imported:bad']);
  });

  it('says nothing of pictures that failed after no element needed them', async () => {
    const skins: string[] = [];
    const { set } = games((_message, skinId) => skins.push(skinId));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    hoisted.failing.add('imported:late');
    hoisted.held.set('imported:late', () => undefined);
    const loading = set.ensure([], [env('imported:late')]);
    await Promise.resolve();
    await set.ensure([]);
    hoisted.held.get('imported:late')!();
    await loading;
    expect(skins).toEqual([]);
  });

  it('tells when the skin cannot be loaded and draws its elements in the host’s skin', async () => {
    const skins: string[] = [];
    const { set } = games((_message, skinId) => skins.push(skinId));
    hoisted.failing.add('imported:bad');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await set.ensure([], [env('imported:bad')]);
    expect(skins).toEqual(['imported:bad']);
    expect(set.skinOf(env('imported:bad'))).toBeNull();
  });

  it('lets go of pictures that finished loading after no element needed them', async () => {
    const { set } = games();
    hoisted.held.set('imported:late', () => undefined);
    const loading = set.ensure([], [env('imported:late')]);
    await Promise.resolve();
    await set.ensure([]);
    hoisted.held.get('imported:late')!();
    await loading;
    expect(hoisted.pictures.map((entry) => entry.destroyed)).toEqual([true]);
    expect(set.skinOf(env('imported:late'))).toBeNull();
  });
});
