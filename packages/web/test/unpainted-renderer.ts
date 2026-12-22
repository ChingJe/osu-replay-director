// The player's renderers with every method of theirs and no WebGL: what they give it to paint is noted.
import { defaultSkinIni } from '@ord/core';
import {
  AlphaFilter,
  BlurFilter,
  ColorMatrixFilter,
  Matrix,
  Texture,
  TextureSource,
} from 'pixi.js';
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
}

const inside = (game: GameRenderer): Inside => game as unknown as Inside;

/** A part of a frame as it is painted, with everything above it in the scene counted in. */
export interface Painted {
  /** `background`, `play` (the objects), `cursor`, `element <key>`, `failure` or `cover`. */
  readonly what: string;
  readonly opacity: number;
  /** Whether a filter takes its colour. */
  readonly grey: boolean;
  /** The renderer that painted it. */
  readonly skin: string;
  /** From the part's own pixels to the canvas's. */
  readonly map: Matrix;
  /** A background's darkness and blur. */
  readonly dim: number;
  readonly blur: number;
  /** What is left of a cropped part, its own pixels. */
  readonly crop: { x: number; y: number; width: number; height: number } | null;
}

function boxOf(mask: Container): NonNullable<Painted['crop']> {
  const { x, y, width, height } = mask.getLocalBounds();
  return { x, y, width, height };
}

const PARTS = /^(background|play|cursor|cover|failure|element .*)$/;

/** The parts of `node`, back to front, as PixiJS would paint them now. */
function paintedIn(node: Container, under: Omit<Painted, 'what' | 'dim' | 'blur'>): Painted[] {
  if (!node.visible) return [];
  const filters = [...(node.filters ?? [])];
  const faded = filters.filter((filter) => filter instanceof AlphaFilter);
  node.updateLocalTransform();
  const mask = (node.mask ?? null) as Container | null;
  const now = {
    ...under,
    opacity: faded.reduce((alpha, filter) => alpha * filter.alpha, under.opacity * node.alpha),
    grey: under.grey || filters.some((filter) => filter instanceof ColorMatrixFilter),
    map: under.map.clone().append(node.localTransform),
    crop: mask === null ? under.crop : boxOf(mask),
  };
  if (now.opacity === 0) return [];
  const children = [...node.children] as Container[];
  if (node.sortableChildren) children.sort((a, b) => a.zIndex - b.zIndex);
  const inside = children.flatMap((child) =>
    node.label === 'background' ? [] : paintedIn(child, now),
  );
  if (PARTS.test(node.label)) {
    if (node.label.startsWith('element') && !children.some((child) => child.visible)) return [];
    const [picture, dimming] = node.children as Container[];
    const blurs = [...(picture?.filters ?? [])].filter((filter) => filter instanceof BlurFilter);
    return [
      {
        ...now,
        what: node.label,
        dim: node.label === 'background' && dimming?.visible === true ? dimming.alpha : 0,
        blur: blurs[0]?.strength ?? 0,
      },
      ...inside,
    ];
  }
  return inside;
}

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
  /** What was painted in the last frame, back to front. */
  painted: Painted[] = [];
  private readonly picture = new Texture({
    source: new TextureSource({ width: 1920, height: 1080 }),
  });
  /** What the play of the last frame was given to: it may have been faded to nothing. */
  private last: { skin: string; look: PlayDrawLook } | null = null;
  private readonly canvas = { addEventListener() {}, removeEventListener() {} };
  private readonly webgl = {
    canvas: this.canvas,
    resolution: 1,
    screen: { width: 1280, height: 720 },
    texture: { initSource() {} },
    render: (what: Container | { container: Container; clear: boolean }) => {
      if (!('container' in what)) this.painted = [];
      const root = 'container' in what ? what.container : what;
      const skin = [...this.games].find(([, game]) => inside(game).root === root)![0];
      const start = { opacity: 1, grey: false, skin, map: new Matrix(), crop: null };
      this.painted.push(...paintedIn(root, start));
    },
  };

  of(skin: string): GameRenderer {
    const [host] = this.games.values();
    if (host !== undefined && this.loading.has(skin)) return host;
    let game = this.games.get(skin);
    if (game === undefined) {
      const config = {
        container: { clientWidth: 1280, clientHeight: 720 },
        sharedRenderer: this.webgl,
        beatmap: makeMap([]),
        hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
        skin: { ini: defaultSkinIni(), image: () => null, animation: () => [] },
        comboColours: [],
        backgroundUrl: null,
        options: { backgroundDim: 0, hidden: false, cursorSize: 1 },
      } as unknown as RendererConfig;
      const made = Reflect.construct(GameRenderer, [config, this.webgl, NO_TEXTURES, this.picture]);
      game = made as GameRenderer;
      const set = made.setPlayLook.bind(made);
      made.setPlayLook = (look: PlayDrawLook) => {
        this.last = { skin, look };
        set(look);
      };
      this.games.set(skin, game);
    }
    return game;
  }

  /** The skin the play of the last frame was painted in, its cursor and 300s, and the background. */
  drawn() {
    const background = this.painted.findLast((part) => part.what === 'background');
    if (this.last === null || background === undefined) throw new Error('No play or background');
    return {
      skin: this.last.skin,
      play: this.last.look,
      background: { dim: background.dim, blur: background.blur },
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
