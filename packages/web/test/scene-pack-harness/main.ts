/// <reference types="vite/client" />
// A page that draws a scene from a style pack with made-up data, for the scene pack checks
// (`scene-packs.e2e.ts`). It is built with Vite and opened in Electron; the test calls
// `window.__scenePackHarness`, which draws a frame of the scene at a moment of a clip of some
// length into a frame of some size, and reads pixels back from the PNG it returned.
import { Application, Texture } from 'pixi.js';
import { CLASSIC_THEME, sceneClock, sceneTimingOf, sceneValues } from '@ord/core';
import type { OptionValues, StylePackManifest, Value } from '@ord/core';
import '../../src/fonts.css';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { StillPack, stillPack } from '../../src/render/pack/still-pack.ts';
import type { StillRequest } from '../../src/render/pack/still-pack.ts';
import { createScenePackView, sceneFill } from '../../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../../src/scenes/scene-pack-view.ts';
import { sampleSceneData } from '../../../../test-support/scene-data.ts';

export interface ScenePackShot {
  manifest: StylePackManifest;
  options?: OptionValues;
  online: boolean;
  failed: boolean;
  /** Ms into the clip, and the clip's length. */
  sceneTime: number;
  duration: number;
  /** The frame, in pixels. */
  width: number;
  height: number;
}

/** A pack of any type drawn as a still picture with the values the test gives it. */
export interface PackShot {
  manifest: StylePackManifest;
  options?: OptionValues;
  /** The values the pack reads, by name (the time is 0). */
  values: Record<string, Value>;
  /**
   * What the beatmap's background is: a picture of 1280 × 720 whose left half is red and right
   * half blue, with a hard edge between; none for no picture.
   */
  background?: 'split';
  width: number;
  height: number;
}

/** The mean colour of the pixels that are not black, and how many there are. */
export interface PixelMean {
  mean: [number, number, number];
  count: number;
}

/** What a read of a picture matches: a colour within `tolerance` of each channel. */
export interface PixelMatch {
  colour: [number, number, number];
  tolerance: number;
}

export interface PixelExtent {
  left: number;
  right: number;
  top: number;
  bottom: number;
  count: number;
}

declare global {
  interface Window {
    __scenePackHarness?: {
      /** The frame as a PNG data URL; draws nothing of the scene the pack does not draw. */
      scene(shot: ScenePackShot): Promise<string>;
      /**
       * The scene's moment as `StillPack` draws it: from the page's shared one (twice, the second
       * time from its cache) and from one made new, each as a PNG data URL.
       */
      still(shot: ScenePackShot): Promise<{ shared: string; cached: string; fresh: string }>;
      /**
       * A pack of any type as `StillPack` draws it, from the page's shared renderer (twice, the
       * second time from its cache) and from one made new, each as a PNG data URL.
       */
      pack(shot: PackShot): Promise<{ shared: string; cached: string; fresh: string }>;
      /** The mean colour of the pixels in `box` that are brighter than black, by `floor`. */
      mean(
        picture: string,
        box: { x: number; y: number; width: number; height: number },
        floor?: number,
      ): Promise<PixelMean | null>;
      /** The colours (r, g, b) of the picture at the given points (picture pixels). */
      sample(picture: string, points: [number, number][]): Promise<[number, number, number][]>;
      /** Where the pixels that match are (inside `box` if given), or null when none does. */
      extent(
        picture: string,
        match: PixelMatch,
        box?: { x: number; y: number; width: number; height: number },
      ): Promise<PixelExtent | null>;
    };
  }
}

/** The RGBA pixels of a PNG data URL over black, as a video shows a pack on it, and its width. */
async function pixels(url: string): Promise<{ data: Uint8ClampedArray; width: number }> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = '#000000';
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(image, 0, 0);
  return { data: context.getImageData(0, 0, image.width, image.height).data, width: image.width };
}

// Drawn as the video draws its scenes: with the text canvases in software (the renderer installs
// this for the page it makes; this page has no renderer).
useSoftwareTextCanvases();

window.__scenePackHarness = {
  async scene(shot) {
    const app = new Application();
    await app.init({
      width: shot.width,
      height: shot.height,
      background: 0x000000,
      preference: 'webgl',
      antialias: true,
      preserveDrawingBuffer: true,
      autoStart: false,
    });
    const pack: ScenePackSource = {
      manifest: shot.manifest as ScenePackSource['manifest'],
      sha256: null,
    };
    const view = await createScenePackView(
      {
        pack,
        options: shot.options ?? {},
        theme: CLASSIC_THEME,
        data: sampleSceneData({ online: shot.online, failed: shot.failed }),
      },
      { avatar: null, background: null },
    );
    app.stage.addChild(view.display);
    view.layout({ width: shot.width, height: shot.height });
    view.update(shot.sceneTime, shot.duration);
    app.render();
    const url = app.canvas.toDataURL('image/png');
    app.stage.removeChild(view.display);
    view.destroy();
    app.destroy(true, { children: true });
    return url;
  },

  async still(shot) {
    const pack: ScenePackSource = {
      manifest: shot.manifest as ScenePackSource['manifest'],
      sha256: null,
    };
    const clock = sceneClock(sceneTimingOf(pack.manifest), shot.sceneTime, shot.duration);
    const values = sceneValues(sampleSceneData({ online: shot.online, failed: shot.failed }));
    const request: StillRequest = {
      pack,
      options: shot.options ?? {},
      theme: CLASSIC_THEME,
      pictures: { identity: 'none', of: () => null },
      fill: sceneFill(new Map(values), clock),
      inputs: { time: clock.time, length: clock.length, online: shot.online, failed: shot.failed },
      size: { width: shot.width, height: shot.height },
    };
    const drawn = async (still: StillPack): Promise<string> => {
      const canvas = document.createElement('canvas');
      canvas.width = shot.width;
      canvas.height = shot.height;
      await still.paint(request, canvas.getContext('2d')!);
      return canvas.toDataURL('image/png');
    };
    const shared = await drawn(stillPack());
    const cached = await drawn(stillPack());
    return { shared, cached, fresh: await drawn(new StillPack()) };
  },

  async pack(shot) {
    let picture: Texture | null = null;
    if (shot.background === 'split') {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#ff0000';
      context.fillRect(0, 0, 640, 720);
      context.fillStyle = '#0000ff';
      context.fillRect(640, 0, 640, 720);
      picture = Texture.from(canvas);
    }
    const values = new Map(Object.entries(shot.values));
    const request: StillRequest = {
      pack: { manifest: shot.manifest, sha256: null } as StillRequest['pack'],
      options: shot.options ?? {},
      theme: CLASSIC_THEME,
      pictures: {
        identity: shot.background ?? 'none',
        of: (ref) =>
          ref.source === 'beatmap' && picture !== null ? { texture: picture, slice: null } : null,
      },
      fill: (scope) => {
        scope.values = values;
        scope.time = 0;
      },
      inputs: { values: shot.values },
      size: { width: shot.width, height: shot.height },
    };
    const drawn = async (still: StillPack): Promise<string> => {
      const canvas = document.createElement('canvas');
      canvas.width = shot.width;
      canvas.height = shot.height;
      await still.paint(request, canvas.getContext('2d')!);
      return canvas.toDataURL('image/png');
    };
    const shared = await drawn(stillPack());
    const cached = await drawn(stillPack());
    return { shared, cached, fresh: await drawn(new StillPack()) };
  },

  async mean(picture, box, floor = 40) {
    const { data, width } = await pixels(picture);
    const sum = [0, 0, 0];
    let count = 0;
    for (let y = box.y; y < box.y + box.height; y++) {
      for (let x = box.x; x < box.x + box.width; x++) {
        const at = (y * width + x) * 4;
        if (data[at]! + data[at + 1]! + data[at + 2]! <= floor) continue;
        sum[0]! += data[at]!;
        sum[1]! += data[at + 1]!;
        sum[2]! += data[at + 2]!;
        count++;
      }
    }
    return count === 0
      ? null
      : { mean: [sum[0]! / count, sum[1]! / count, sum[2]! / count], count };
  },

  async sample(picture, points) {
    const { data, width } = await pixels(picture);
    return points.map(([x, y]) => {
      const at = (y * width + x) * 4;
      return [data[at]!, data[at + 1]!, data[at + 2]!];
    });
  },

  async extent(picture, match, box) {
    const { data, width } = await pixels(picture);
    const height = data.length / 4 / width;
    const left = box?.x ?? 0;
    const top = box?.y ?? 0;
    const right = Math.min(width, left + (box?.width ?? width));
    const bottom = Math.min(height, top + (box?.height ?? height));
    let found: PixelExtent | null = null;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const at = (y * width + x) * 4;
        const hit = match.colour.every(
          (channel, index) => Math.abs(data[at + index]! - channel) <= match.tolerance,
        );
        if (!hit) continue;
        found =
          found === null
            ? { left: x, right: x, top: y, bottom: y, count: 1 }
            : {
                left: Math.min(found.left, x),
                right: Math.max(found.right, x),
                top: Math.min(found.top, y),
                bottom: Math.max(found.bottom, y),
                count: found.count + 1,
              };
      }
    }
    return found;
  },
};
