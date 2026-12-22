// The player's renderers with every method of theirs and no WebGL: what they give it to paint is noted.
import { defaultSkinIni } from '@ord/core';
import type { Container } from 'pixi.js';
import type { PlayDrawLook } from '../src/render/play-route.ts';
import { GameRenderer } from '../src/render/renderer.ts';
import type { RendererConfig, StageLook } from '../src/render/types.ts';
import { makeMap } from './play-helpers.ts';

/** What the tests read of a renderer besides its public parts. */
interface Inside {
  readonly root: Container;
  readonly look: StageLook;
  readonly playLayers: readonly Container[];
  readonly dimAmount: number;
  readonly blurAmount: number;
}

const inside = (game: GameRenderer): Inside => game as unknown as Inside;

const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
  sources: [],
  bytes: 0,
};

export class UnpaintedRenderers {
  /** By skin; the first one made is the player's own. */
  readonly games = new Map<string, GameRenderer>();
  /** The skins still on their way: the player's own renderer draws for them. */
  readonly loading = new Set<string>();
  /** The roots painted in the last frame. */
  private painted: Container[] = [];
  private readonly looks = new Map<GameRenderer, PlayDrawLook>();
  private readonly canvas = { addEventListener() {}, removeEventListener() {} };
  private readonly webgl = {
    canvas: this.canvas,
    resolution: 1,
    screen: { width: 1280, height: 720 },
    texture: { initSource() {} },
    render: (what: Container | { container: Container; clear: boolean }) => {
      if (!('container' in what)) this.painted = [];
      this.painted.push('container' in what ? what.container : what);
    },
  };

  of(skin: string): GameRenderer {
    const [host] = this.games.values();
    if (host !== undefined && this.loading.has(skin)) return host;
    let game = this.games.get(skin);
    if (game === undefined) {
      const config = {
        container: { clientWidth: 1280, clientHeight: 720 },
        frame: { width: 1920, height: 1080 },
        sharedRenderer: this.webgl,
        beatmap: makeMap([]),
        hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
        skin: { ini: defaultSkinIni(), image: () => null, animation: () => [] },
        comboColours: [],
        backgroundUrl: null,
        options: { backgroundDim: 0, hidden: false, cursorSize: 1 },
      } as unknown as RendererConfig;
      const made = Reflect.construct(GameRenderer, [config, this.webgl, NO_TEXTURES, null]);
      game = made as GameRenderer;
      const set = made.setPlayLook.bind(made);
      made.setPlayLook = (look: PlayDrawLook) => {
        this.looks.set(made, look);
        set(look);
      };
      this.games.set(skin, game);
    }
    return game;
  }

  /** The skin the play of the last frame was painted in, its cursor and 300s, and the background. */
  drawn() {
    const [[ownSkin, own]] = [...this.games] as [[string, GameRenderer]];
    const other = [...this.games].find(
      ([, game]) => game !== own && this.painted.includes(inside(game).root),
    );
    const [skin, game] = other ?? [ownSkin, own];
    const { dimAmount: dim, blurAmount: blur } = inside(own);
    return {
      skin,
      play: this.looks.get(game)!,
      background: { dim, blur },
    };
  }

  /** How the picture of `skin` is faded, sunk and coloured. */
  stateOf(skin: string): { alpha: number; sunk: boolean; filters: number } {
    const { look, playLayers } = inside(this.games.get(skin)!);
    return {
      alpha: playLayers[0]!.alpha,
      sunk: playLayers.some((layer) => layer.pivot.y !== 0),
      filters: (look.stage.filters ?? []).length,
    };
  }
}
