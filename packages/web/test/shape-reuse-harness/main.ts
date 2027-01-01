/** Plays a style pack in two renderers that share the shapes' textures, next to the same frames drawn from nothing. */
import type { StylePackManifest } from '@ord/core';
import { CLASSIC_THEME } from '@ord/core';
import { Container, DOMAdapter, WebGLRenderer } from 'pixi.js';
import { PackRenderer } from '../../src/render/pack/pack-renderer.ts';
import { shapeTextures } from '../../src/render/pack/shape-textures.ts';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';

export interface ReuseRun {
  /** The frames (`<renderer> <time>`) whose pixels are not those drawn from nothing. */
  readonly wrong: string[];
  readonly frames: number;
  /** Partly covered pixels in all the frames. */
  readonly partly: number;
  readonly drawn: number;
  readonly canvases: number;
  /** What is kept once every view is gone and the store is cleared. */
  readonly left: { readonly count: number; readonly bytes: number };
}

declare global {
  interface Window {
    __shapeReuse?: {
      /** With `loseAt`, the first renderer loses its context before that frame and is replaced after the next. */
      play(
        manifest: StylePackManifest,
        density: number,
        times: readonly number[],
        loseAt: number | null,
      ): Promise<ReuseRun>;
    };
  }
}

useSoftwareTextCanvases();

let canvasesMade = 0;
{
  const adapter = DOMAdapter.get();
  DOMAdapter.set({
    ...adapter,
    createCanvas: (width, height) => {
      canvasesMade++;
      return adapter.createCanvas(width, height);
    },
  });
}

interface Shown {
  readonly name: string;
  readonly frame: VideoFrame;
}

class Player {
  private readonly holder = new Container();
  private readonly pack: PackRenderer;
  private readonly size: { width: number; height: number };
  private renderer: WebGLRenderer;

  private constructor(
    pack: PackRenderer,
    renderer: WebGLRenderer,
    size: { width: number; height: number },
  ) {
    this.pack = pack;
    this.renderer = renderer;
    this.size = size;
  }

  static async open(manifest: StylePackManifest, density: number): Promise<Player> {
    const pack = new PackRenderer({
      pack: { manifest, sha256: null } as never,
      options: {},
      theme: CLASSIC_THEME,
      pictures: () => null,
      onReady: () => {},
    });
    await pack.ready;
    pack.layout(density);
    const size = { width: manifest.box.width * density, height: manifest.box.height * density };
    const player = new Player(pack, await Player.#start(size), size);
    player.holder.scale.set(density);
    player.holder.addChild(pack.display);
    return player;
  }

  static async #start(size: { width: number; height: number }): Promise<WebGLRenderer> {
    const renderer = new WebGLRenderer();
    await renderer.init({ ...size, antialias: false, backgroundAlpha: 0 });
    return renderer;
  }

  update(time: number): void {
    this.pack.frame((scope) => {
      scope.values = new Map([['time', time]]);
      scope.time = time;
    }, 0);
  }

  /** The frame as an encoder is handed it: read only after the frames that follow are drawn. */
  show(name: string): Shown {
    this.renderer.render({ container: this.holder, clear: true });
    return { name, frame: new VideoFrame(this.renderer.canvas, { timestamp: 0 }) };
  }

  async lose(): Promise<void> {
    const { canvas, gl } = this.renderer;
    const lost = new Promise((resolve) =>
      canvas.addEventListener('webglcontextlost', resolve, { once: true }),
    );
    gl.getExtension('WEBGL_lose_context')!.loseContext();
    await lost;
  }

  async replaceRenderer(): Promise<void> {
    const old = this.renderer;
    this.renderer = await Player.#start(this.size);
    old.destroy();
  }

  destroy(): void {
    this.holder.removeChildren();
    this.pack.destroy();
    this.holder.destroy();
    this.renderer.destroy();
  }
}

function pixelsOf({ frame }: Shown): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = frame.displayWidth;
  canvas.height = frame.displayHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(frame, 0, 0);
  frame.close();
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

const partlyCovered = (pixels: Uint8ClampedArray): number => {
  let count = 0;
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at]! > 0 && pixels[at]! < 255) count++;
  return count;
};

window.__shapeReuse = {
  async play(manifest, density, times, loseAt) {
    shapeTextures.clear();
    const [drawnBefore, canvasesBefore] = [shapeTextures.drawn, canvasesMade];
    const first = await Player.open(manifest, density);
    const second = await Player.open(manifest, density);
    const shown: { readonly time: number; readonly picture: Shown }[] = [];
    let behind = times[0]!;
    second.update(behind);
    for (const [index, time] of times.entries()) {
      if (index === loseAt) await first.lose();
      first.update(time);
      // The second still shows its last frame, whose textures the first's new ones must not be.
      shown.push({ time: behind, picture: second.show(`second ${behind}`) });
      if (loseAt !== null && index === loseAt + 1) await first.replaceRenderer();
      if (index !== loseAt) shown.push({ time, picture: first.show(`first ${time}`) });
      behind = time + 7;
      second.update(behind);
    }
    const drawn = shapeTextures.drawn - drawnBefore;
    const canvases = canvasesMade - canvasesBefore;
    first.destroy();
    second.destroy();
    shapeTextures.clear();
    const left = { count: shapeTextures.count, bytes: shapeTextures.bytes };

    const wrong: string[] = [];
    let partly = 0;
    for (const { time, picture } of shown) {
      const fresh = await Player.open(manifest, density);
      fresh.update(time);
      const wanted = pixelsOf(fresh.show('fresh'));
      fresh.destroy();
      shapeTextures.clear();
      const given = pixelsOf(picture);
      if (given.some((value, at) => value !== wanted[at])) wrong.push(picture.name);
      partly += partlyCovered(wanted);
    }
    return { wrong, frames: shown.length, partly, drawn, canvases, left };
  },
};
