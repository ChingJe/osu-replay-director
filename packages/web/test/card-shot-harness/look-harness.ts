/// <reference types="vite/client" />
// The page side of the look checks (`look-checks.e2e.ts`): draws one built-in look (a card at its
// moments, a HUD element in a state of the play, a thumbnail style) with the real `PackRenderer`
// and the fonts of the page, runs the text box checker on the nodes the renderer measured, and,
// when asked, returns the picture and collects it into a sheet. `window.__lookChecks.run` takes
// a request (see `test-support/look-request.ts`); the test lays out the same states the unit
// tests do.
import {
  Application,
  CanvasTextMetrics,
  RenderTexture,
  Texture,
  TextStyle,
  fontStringFromTextStyle,
} from 'pixi.js';
import type { Container } from 'pixi.js';
import {
  BUILTIN_PACKS,
  PackPlayData,
  REFERENCE_FRAME,
  sceneClock,
  sceneTimingOf,
  sceneValues,
} from '@ord/core';
import type { FontId, FrameScope, ImageRef, StylePackManifest, Value } from '@ord/core';
import { PlaceTimeline } from '../../../core/src/style-packs/run/follow-places.ts';
import { modPlates } from '../../../../test-support/thumbnail-mod-plates.ts';
import type { NodeBox } from '../../../../test-support/frame-node-boxes.ts';
import { checkTextBoxes } from '../../../../test-support/frame-text-boxes.ts';
import type { TextReport } from '../../../../test-support/frame-text-boxes.ts';
import { momentsOf } from '../../../../test-support/look-request.ts';
import type { LookRequest } from '../../../../test-support/look-request.ts';
import { loadHudFont, videoFontFamily } from '../../src/render/hud/font.ts';
import { PackRenderer } from '../../src/render/pack/pack-renderer.ts';
import { PackTextMeasurer } from '../../src/render/pack/pack-text.ts';
import { shapeTextures } from '../../src/render/pack/shape-textures.ts';
import type { DrawablePicture } from '../../src/render/pack/pack-view.ts';
import { sceneFill } from '../../src/scenes/scene-pack-view.ts';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { labelInks } from './label-ink.ts';
import type { LabelInk } from './label-ink.ts';
import { addCell, sheetPages } from './look-sheets.ts';

/** What the page tells of one moment of a case. */
export interface LookMoment {
  readonly name: string;
  /** The checker's report on the nodes the renderer drew. */
  readonly report: TextReport;
  /** The plates of the thumbnail's mods row as the renderer drew them (none for the other looks). */
  readonly modPlates: readonly NodeBox[];
  /** The frame as a PNG data URL, when it was asked for. */
  readonly png?: string;
  /** What the pictures of the smooth shapes take once the moment is drawn, bytes, and how many there are. */
  readonly shapes: {
    readonly bytes: number;
    readonly count: number;
    /** How many pictures were drawn from the start of the case (one a picture is let go of and needed again is drawn again). */
    readonly made: number;
    /** The pictures that take most, largest first: what they are, and their size in texels. */
    readonly largest: { readonly key: string; readonly bytes: number }[];
  };
  /** Where the ink of each label is on its plate, when it was asked for. */
  readonly labels?: LabelInk[];
}

/** The ascent and descent PixiJS gives the text of a font. */
export interface FontBox {
  readonly ascent: number;
  readonly descent: number;
}

/** The vertical ink of some characters of a font, see `glyphInk`. */
export interface GlyphInk {
  readonly capHeight: number;
  readonly box: number;
  readonly ink: { readonly character: string; readonly up: number; readonly down: number }[];
}

/** What a request asks besides the check. */
export interface LookOptions {
  /** Whether to return the pictures, and keep them for the sheet of `sheet`. */
  readonly pictures: boolean;
  /** The sheet the cells go to, and the label of each moment's cell (`label` gets the moment). */
  readonly sheet?: string;
  readonly label?: string;
  /** Output pixels to a pixel of the pack (1 by default; 2 is 4K): the shapes are drawn at it. */
  readonly density?: number;
  /** Whether to measure the ink of the labels on their plates (this draws the frame too). */
  readonly labels?: boolean;
  /** With `labels`: whether each label is returned enlarged, a PNG data URL. */
  readonly crops?: boolean;
}

declare global {
  interface Window {
    __lookChecks?: {
      run(request: LookRequest, options: LookOptions): Promise<LookMoment[]>;
      /** The pages of the sheet `name` as PNG data URLs, and forgets its cells. */
      sheet(name: string): Promise<string[]>;
      /** The ascent and descent PixiJS measures for a font at a size, weight and slant, px. */
      fontBox(font: FontId, size: number, weight: number, italic: boolean): Promise<FontBox>;
      /**
       * Where the ink of each of `characters` is on a text's baseline, px (up and down), with the
       * height of a capital `H` and the height of the font box PixiJS gives the text.
       */
      glyphInk(
        font: FontId,
        size: number,
        weight: number,
        italic: boolean,
        characters: readonly string[],
      ): Promise<GlyphInk>;
      /** The width PixiJS measures for each of `texts` in a font at a size, weight and slant, px. */
      textWidths(
        font: FontId,
        size: number,
        weight: number,
        italic: boolean,
        texts: readonly string[],
      ): Promise<number[]>;
    };
  }
}

useSoftwareTextCanvases();

/** What shows under a card, a HUD element and a thumbnail where they draw nothing. */
const GROUND = { card: '#0c1220', hud: '#1b1d23', thumbnail: '#000000' } as const;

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
function pictureOf(ref: ImageRef): DrawablePicture | null {
  let hue = 160;
  if (ref.source === 'avatar') hue = 40;
  else if (ref.source === 'beatmap') hue = 300;
  else if (ref.source === 'picture')
    hue = ref.id.startsWith('c') ? 205 : 20 + (ref.id.charCodeAt(0) % 12) * 30;
  return { texture: scenery(hue), slice: null };
}

function manifestOf(id: string): StylePackManifest {
  const found = BUILTIN_PACKS.find((entry) => entry.manifest.id === id);
  if (found === undefined) throw new Error(`${id} is not a built-in pack`);
  return found.manifest;
}

/** What fills the scope of a frame of `request` at `moment`. */
function fillOf(
  request: LookRequest,
  manifest: StylePackManifest,
  moment: string,
): [fill: (scope: FrameScope) => void, time: number] {
  if (request.surface === 'card') {
    const timing = sceneTimingOf(
      manifest as StylePackManifest & { scene: NonNullable<StylePackManifest['scene']> },
    );
    const time = request.times[moment]!;
    return [sceneFill(sceneValues(request.data), sceneClock(timing, time, request.length)), time];
  }
  if (request.surface === 'hud') {
    const timeline =
      request.places === null
        ? null
        : new PlaceTimeline(request.places.map(([time, place, known]) => ({ time, place, known })));
    return [
      (scope) => {
        scope.values = new Map(Object.entries(request.values));
        scope.time = request.time;
        scope.play = new PackPlayData(
          1,
          new Map(Object.entries(request.events)),
          new Map(Object.entries(request.tracks)),
          null,
          new Map(),
          new Map(),
          timeline === null ? null : () => timeline,
        );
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
async function renderer(): Promise<Application['renderer']> {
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
async function picture(
  display: Container,
  box: { width: number; height: number },
): Promise<HTMLCanvasElement> {
  const gl = await renderer();
  const texture = RenderTexture.create({ width: box.width, height: box.height });
  try {
    gl.render({ container: display, target: texture, clear: true });
    return gl.extract.canvas({ target: texture }) as HTMLCanvasElement;
  } finally {
    texture.destroy(true);
  }
}

/** `canvas` over `ground`, as a canvas. */
function groundCanvas(canvas: HTMLCanvasElement, ground: string): HTMLCanvasElement {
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
function onGround(canvas: HTMLCanvasElement, ground: string): string {
  return groundCanvas(canvas, ground).toDataURL('image/png');
}

window.__lookChecks = {
  async fontBox(font, size, weight, italic) {
    await loadHudFont();
    const style = new TextStyle({
      fontFamily: videoFontFamily(font),
      fontSize: size,
      fontWeight: String(weight) as TextStyle['fontWeight'],
      fontStyle: italic ? 'italic' : 'normal',
    });
    // The font the page draws with must be ready, or the fallback's box would be measured.
    await document.fonts.load(fontStringFromTextStyle(style), 'H');
    const { ascent, descent } = CanvasTextMetrics.measureFont(fontStringFromTextStyle(style));
    return { ascent, descent };
  },
  async glyphInk(font, size, weight, italic, characters) {
    await loadHudFont();
    const style = new TextStyle({
      fontFamily: videoFontFamily(font),
      fontSize: size,
      fontWeight: String(weight) as TextStyle['fontWeight'],
      fontStyle: italic ? 'italic' : 'normal',
    });
    const css = fontStringFromTextStyle(style);
    await document.fonts.load(css, 'H');
    const { ascent, descent } = CanvasTextMetrics.measureFont(css);
    // The same canvas context the renderer measures the ink of a capital with.
    const context = CanvasTextMetrics._context;
    context.font = css;
    context.letterSpacing = '0px';
    const up = (character: string): number =>
      context.measureText(character).actualBoundingBoxAscent ?? 0;
    return {
      capHeight: up('H'),
      box: ascent + descent,
      ink: characters.map((character) => {
        const found = context.measureText(character);
        return {
          character,
          up: found.actualBoundingBoxAscent ?? 0,
          down: found.actualBoundingBoxDescent ?? 0,
        };
      }),
    };
  },
  async textWidths(font, size, weight, italic, texts) {
    await loadHudFont();
    const style = new TextStyle({
      fontFamily: videoFontFamily(font),
      fontSize: size,
      fontWeight: String(weight) as TextStyle['fontWeight'],
      fontStyle: italic ? 'italic' : 'normal',
    });
    await document.fonts.load(fontStringFromTextStyle(style), 'H');
    return texts.map((text) => CanvasTextMetrics.measureText(text, style).width);
  },
  async run(request, options) {
    await loadHudFont();
    const manifest = manifestOf(request.pack);
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => {
      const text = args.map(String).join(' ');
      // The renderer leaves a pack it cannot draw out of the frame and says so once.
      if (text.includes('could not be drawn')) warnings.push(text);
      warn(...args);
    };
    const draw = new PackRenderer({
      pack: { manifest, sha256: null },
      options: request.options,
      theme: request.theme,
      pictures: pictureOf,
      onReady: () => {},
    });
    const results: LookMoment[] = [];
    const density = options.density ?? 1;
    // Every case starts with no picture of a shape kept, so that what it takes is its own.
    shapeTextures.clear();
    const madeBefore = shapeTextures.made;
    try {
      await draw.ready;
      draw.layout({ height: REFERENCE_FRAME.height * density }, 1);
      for (const name of momentsOf(request)) {
        const [fill, pictureTime] = fillOf(request, manifest, name);
        draw.frame(fill, pictureTime);
        if (warnings.length > 0) throw new Error(warnings.join('\n'));
        const shapes = {
          bytes: shapeTextures.bytes,
          count: shapeTextures.count,
          made: shapeTextures.made - madeBefore,
          largest: shapeTextures.largest(6),
        };
        const report = checkTextBoxes(
          draw.nodes,
          manifest.box,
          new PackTextMeasurer(request.theme, draw.resources),
          request.theme.fonts,
        );
        const texts = report.texts.map(
          ({ id, text, x0, y0, x1, y1, shrink, fitScale, size, lines, glyphs }) => ({
            id,
            text,
            x0,
            y0,
            x1,
            y1,
            shrink,
            fitScale,
            size,
            lines,
            ...(glyphs === undefined ? {} : { glyphs }),
          }),
        );
        if (!options.pictures && options.labels !== true) {
          results.push({
            name,
            report: { ...report, texts },
            modPlates: modPlates(draw.nodes),
            shapes,
          });
          continue;
        }
        const canvas = await picture(draw.display, manifest.box);
        const ground = GROUND[request.surface];
        const ink =
          options.labels === true
            ? labelInks(draw.nodes, groundCanvas(canvas, ground), options.crops === true)
            : null;
        results.push({
          name,
          report: { ...report, texts },
          modPlates: modPlates(draw.nodes),
          shapes,
          ...(options.pictures ? { png: onGround(canvas, ground) } : {}),
          ...(ink === null ? {} : { labels: ink }),
        });
        if (options.pictures && options.sheet !== undefined) {
          addCell(
            options.sheet,
            canvas,
            `${options.label ?? ''}${request.surface === 'card' ? ` | ${name}` : ''}`,
            ground,
            request.surface,
          );
        }
      }
    } finally {
      console.warn = warn;
      draw.destroy();
    }
    return results;
  },

  async sheet(name) {
    return sheetPages(name);
  },
};
