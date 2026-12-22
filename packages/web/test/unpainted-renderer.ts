// The player's renderers with every method of theirs and no WebGL: what they give it to paint is noted.
import { defaultSkinIni } from '@ord/core';
import { BlurFilter, Texture, TextureSource } from 'pixi.js';
import type { Container, WebGLRenderer } from 'pixi.js';
import type { PlayDrawLook } from '../src/render/play-route.ts';
import { GameRenderer } from '../src/render/renderer.ts';
import type { RenderFrame, RendererConfig, StageLook } from '../src/render/types.ts';
import { FramePixels } from './frame-pixels.ts';
import { makeMap } from './play-helpers.ts';

/** What the tests read of a renderer besides its public parts. */
interface Inside {
  readonly root: Container;
  readonly look: StageLook;
  readonly playLayers: readonly Container[];
}

const inside = (game: GameRenderer): Inside => game as unknown as Inside;

/** The backgrounds `node` shows, back to front. */
function backgroundsIn(node: Container): Container[] {
  if (!node.visible || node.alpha === 0) return [];
  if (node.label === 'background') return [node];
  const children = [...node.children] as Container[];
  if (node.sortableChildren) children.sort((a, b) => a.zIndex - b.zIndex);
  return children.flatMap(backgroundsIn);
}

const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
  sources: [],
  bytes: 0,
};

const PLAYER = { width: 1280, height: 720 };
const EXPORT = { width: 1920, height: 1080 };

export class UnpaintedRenderers {
  /** By skin; the first one made is the player's own. */
  readonly games = new Map<string, GameRenderer>();
  /** The skins still on their way: the player's own renderer draws for them. */
  readonly loading = new Set<string>();
  readonly pixels: FramePixels;
  /** The picture of the beatmap's background. */
  readonly picture = new Texture({ source: new TextureSource(EXPORT) });
  private readonly exporting: boolean;
  /** What the play of the last frame was given to: it may have been faded to nothing. */
  private last: { skin: string; look: PlayDrawLook } | null = null;
  /** The time each last drew the play at. */
  private readonly times = new Map<string, string>();
  private readonly canvas = { addEventListener() {}, removeEventListener() {} };
  readonly webgl: WebGLRenderer;

  /** The renderers of an export, which draw into textures, or those of the player. */
  constructor(kind: 'player' | 'export' = 'player') {
    this.exporting = kind === 'export';
    this.pixels = new FramePixels(this.exporting ? EXPORT : PLAYER);
    this.webgl = {
      canvas: this.canvas,
      gl: { isContextLost: () => false },
      resolution: 1,
      screen: this.pixels.size,
      texture: { initSource() {} },
      render: (what: Container | Parameters<FramePixels['render']>[0]) => {
        const drawn = 'container' in what ? what : { container: what };
        const by = [...this.games].find(([, game]) => inside(game).root === drawn.container);
        this.pixels.render(drawn, by === undefined ? '' : `${by[0]} ${this.times.get(by[0])}`);
      },
    } as unknown as WebGLRenderer;
  }

  of(skin: string): GameRenderer {
    const [host] = this.games.values();
    if (host !== undefined && this.loading.has(skin)) return host;
    let game = this.games.get(skin);
    if (game === undefined) {
      const config = {
        container: { clientWidth: PLAYER.width, clientHeight: PLAYER.height },
        frame: EXPORT,
        sharedRenderer: this.webgl,
        beatmap: makeMap([]),
        hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
        skin: { ini: defaultSkinIni(), image: () => null, animation: () => [] },
        comboColours: [],
        backgroundUrl: null,
        options: { backgroundDim: 0, hidden: false, cursorSize: 1 },
        fixedSize: this.exporting,
        drawBackground: !this.exporting,
      } as unknown as RendererConfig;
      const made = Reflect.construct(GameRenderer, [config, this.webgl, NO_TEXTURES, this.picture]);
      game = made as GameRenderer;
      const prepare = made.prepare.bind(made);
      made.prepare = (frame: RenderFrame, hud?: boolean) => {
        this.times.set(skin, frame.time.toFixed(3));
        prepare(frame, hud);
      };
      const set = made.setPlayLook.bind(made);
      made.setPlayLook = (look: PlayDrawLook) => {
        this.last = { skin, look };
        set(look);
      };
      this.games.set(skin, game);
    }
    return game;
  }

  /** The skin the play of the last frame was drawn in, its cursor and 300s, and the background. */
  drawn() {
    const [host] = this.games.values();
    const background = host === undefined ? undefined : backgroundsIn(inside(host).root).at(-1);
    if (this.last === null || background === undefined) throw new Error('No play or background');
    const [picture, dimming] = background.children as Container[];
    const blur = [...(picture?.filters ?? [])].find((filter) => filter instanceof BlurFilter);
    return {
      skin: this.last.skin,
      play: this.last.look,
      background: {
        dim: dimming?.visible === true ? dimming.alpha : 0,
        blur: ((blur?.strength ?? 0) * EXPORT.height) / this.pixels.size.height,
      },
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
