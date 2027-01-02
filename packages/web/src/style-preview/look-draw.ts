/// <reference types="vite/client" />
// What draws a built-in or a made style in a state of the play for a picture: the made-up pictures
// that stand in for the data's, what fills the scope of a frame from a request, the WebGL
// renderer the pictures are drawn with and the loop over the moments of a request. The look
// checks of the built-in styles and the preview of a folder of styles both draw with it, so that
// they draw the same.
import { Application, RenderTexture, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { paramValues, sceneClock, sceneTimingOf } from '@ord/core';
import { cardValues, hudCursor, hudPlay, momentsOf } from '@ord/core/style-commands';
import type { FrameScope, ImageRef, StylePackManifest, Value } from '@ord/core';
import type { LookRequest } from '@ord/core/style-commands';
import { sceneFill } from '../scenes/scene-pack-view.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import { HeldFlags, withoutUnreadableFlags } from '../render/media/held-flags.ts';
import { PackRenderer } from '../render/pack/pack-renderer.ts';
import { straightCanvas } from '../render/straight-canvas.ts';
import { shapeTextures } from '../render/pack/shape-textures.ts';
import type { PackSource } from '../render/pack/pack-resources.ts';
import type { DrawablePicture } from '../render/pack/pack-view.ts';

/** What shows under a card, a HUD element and a thumbnail where they draw nothing. */
export const GROUND = { card: '#0c1220', hud: '#1b1d23', thumbnail: '#000000' } as const;

const sceneryCache = new Map<number, Texture>();

/** A made-up picture: a sky over two hills, in the tone of `hue`. */
function scenery(hue: number): Texture {
  let texture = sceneryCache.get(hue);
  if (texture === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d')!;
    context.fillStyle = `hsl(${hue},45%,22%)`;
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = `hsl(${(hue + 40) % 360},70%,68%)`;
    context.beginPath();
    context.arc(416, 208, 60, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = `hsl(${hue},40%,14%)`;
    context.beginPath();
    context.moveTo(0, 256);
    context.lineTo(208, 240);
    context.lineTo(440, 248);
    context.lineTo(640, 236);
    context.lineTo(640, 360);
    context.lineTo(0, 360);
    context.fill();
    texture = Texture.from(canvas);
    sceneryCache.set(hue, texture);
  }
  return texture;
}

/** The picture a request's image reference stands for: the same made-up pictures every time. */
export function pictureOf(ref: ImageRef): DrawablePicture | null {
  let hue = 160;
  if (ref.source === 'avatar') hue = 40;
  else if (ref.source === 'beatmap') hue = 300;
  else if (ref.source === 'picture')
    hue = ref.id.startsWith('c') ? 205 : 20 + (ref.id.charCodeAt(0) % 12) * 30;
  return { texture: scenery(hue), slice: null };
}

/** What fills the scope of a frame of `request` at `moment`. */
export function fillOf(
  request: LookRequest,
  manifest: StylePackManifest,
  moment: string,
): [fill: (scope: FrameScope) => void, time: number] {
  if (request.surface === 'card') {
    const timing = sceneTimingOf(
      manifest as StylePackManifest & { scene: NonNullable<StylePackManifest['scene']> },
      paramValues(manifest, request.options, request.theme),
    );
    const time = request.times[moment]!;
    return [sceneFill(cardValues(request), sceneClock(timing, time, request.length)), time];
  }
  if (request.surface === 'hud') {
    return [
      (scope) => {
        scope.values = new Map(Object.entries(request.values));
        scope.time = request.time;
        scope.play = hudPlay(request);
        scope.cursor = hudCursor(request);
      },
      request.time,
    ];
  }
  return [
    (scope) => {
      scope.values = new Map<string, Value>(Object.entries(request.values));
      scope.time = 0;
    },
    0,
  ];
}

let app: Application | null = null;

/** The one WebGL renderer the pictures are drawn with, made when first needed. */
export async function renderer(): Promise<Application['renderer']> {
  if (app === null) {
    const made = new Application();
    await made.init({
      width: 16,
      height: 16,
      preference: 'webgl',
      // As the renderer of the preview and the export.
      antialias: false,
      autoStart: false,
      backgroundAlpha: 0,
    });
    app = made;
  }
  return app.renderer;
}

/** Draws `renderer`'s display, on a clear ground, to a canvas of the pack's box. */
export async function picture(
  display: Container,
  box: { width: number; height: number },
): Promise<HTMLCanvasElement> {
  const gl = await renderer();
  const texture = RenderTexture.create({ width: box.width, height: box.height });
  try {
    gl.render({ container: display, target: texture, clear: true });
    return straightCanvas(gl, texture);
  } finally {
    texture.destroy(true);
  }
}

/** `canvas` over `ground`, as a canvas. */
export function groundCanvas(canvas: HTMLCanvasElement, ground: string): HTMLCanvasElement {
  const whole = document.createElement('canvas');
  whole.width = canvas.width;
  whole.height = canvas.height;
  const context = whole.getContext('2d')!;
  context.fillStyle = ground;
  context.fillRect(0, 0, whole.width, whole.height);
  context.drawImage(canvas, 0, 0);
  return whole;
}

/** `canvas` over `ground`, as a PNG data URL. */
export function onGround(canvas: HTMLCanvasElement, ground: string): string {
  return groundCanvas(canvas, ground).toDataURL('image/png');
}

/** What the loop over the moments of a request gives its visitor. */
export interface DrawnMoment {
  readonly name: string;
  readonly draw: PackRenderer;
}

/**
 * Draws `request` with the pack: makes the renderer, waits for the pack's pictures and fonts, and
 * draws each moment of the request in turn, giving it to `visit` while it is on the renderer. A
 * warning the renderer gives that the pack could not be drawn is thrown. `density` is the output
 * pixels to a pixel of the pack (the shapes are drawn at it).
 */
export async function drawMoments(
  request: LookRequest,
  pack: Readonly<PackSource>,
  density: number,
  visit: (moment: DrawnMoment) => Promise<void> | void,
): Promise<void> {
  // Every request starts with no picture of a shape kept, so that what is drawn is its own.
  shapeTextures.clear();
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => {
    const text = args.map(String).join(' ');
    // The renderer leaves a pack it cannot draw out of the frame and says so once.
    if (text.includes('could not be drawn')) warnings.push(text);
    warn(...args);
  };
  const media = windowAssetMedia();
  const flags = new HeldFlags(media);
  const draw = new PackRenderer({
    pack,
    options: request.options,
    theme: request.theme,
    pictures: (ref) => (ref.source === 'flag' ? flags.picture(ref.id) : pictureOf(ref)),
    onReady: () => {},
  });
  try {
    await draw.ready;
    draw.layout(density);
    for (const name of momentsOf(request)) {
      const [fill, pictureTime] = fillOf(request, pack.manifest, name);
      const paint = (): void =>
        draw.frame((scope) => {
          fill(scope);
          withoutUnreadableFlags(scope.values, media);
        }, pictureTime);
      paint();
      // The flags are the application's own: a picture shows them, not a stand-in.
      if (await flags.settle()) paint();
      if (warnings.length > 0) throw new Error(warnings.join('\n'));
      await visit({ name, draw });
    }
  } finally {
    console.warn = warn;
    draw.destroy();
    flags.release();
  }
}
