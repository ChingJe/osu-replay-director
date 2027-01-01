/// <reference types="vite/client" />
// The page side of the look checks (`look-checks.e2e.ts`): draws one built-in look (a card at its
// moments, a HUD element in a state of the play, a thumbnail style) with the real `PackRenderer`
// and the fonts of the page, runs the text box checker on the nodes the renderer measured, and,
// when asked, returns the picture and collects it into a sheet. `window.__lookChecks.run` takes
// a request (see `test-support/look-request.ts`); the test lays out the same states the unit
// tests do.
import { CanvasTextMetrics, TextStyle, fontStringFromTextStyle } from 'pixi.js';
import { BUILTIN_PACKS } from '@ord/core';
import type { FontId, FrameShape, StylePackManifest } from '@ord/core';
import { modPlates } from '../../../../test-support/thumbnail-mod-plates.ts';
import type { NodeBox } from '../../../../test-support/frame-node-boxes.ts';
import { checkTextBoxes } from '../../../../test-support/frame-text-boxes.ts';
import type { TextReport } from '../../../../test-support/frame-text-boxes.ts';
import type { LookRequest } from '../../../../test-support/look-request.ts';
import { loadHudFont, videoFontFamily } from '../../src/render/hud/font.ts';
import { PackTextMeasurer } from '../../src/render/pack/pack-text.ts';
import { shapeTextures } from '../../src/render/pack/shape-textures.ts';
import {
  GROUND,
  drawMoments,
  groundCanvas,
  onGround,
  picture,
} from '../../src/style-preview/look-draw.ts';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { drawWhole } from '../../src/style-preview/preview-page.ts';
import type { PreviewPlaced, PreviewStyle } from '../../src/style-preview/preview-page.ts';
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
    readonly drawn: number;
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
      /** The whole picture of elements, drawn as the preview command draws it (a PNG data URL). */
      whole(styles: PreviewStyle[], placed: PreviewPlaced[], shape: FrameShape): Promise<string>;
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

/** The lightest and heaviest weight of a face: one number, or a variable font's range. */
function weightsOf(face: FontFace): readonly [number, number] {
  const [low, high] = face.weight.split(/\s+/).map((value) => {
    if (value === 'normal') return 400;
    if (value === 'bold') return 700;
    return Number(value);
  });
  return [low!, high ?? low!];
}

/**
 * The faces of `family` the page draws `weight` from: those of the asked slant (the upright ones
 * when there is no italic), of the weight CSS picks. That is a face holding the weight; else,
 * asked 400 to 500, a heavier face up to 500, then a lighter, then a heavier; asked less, a lighter
 * first; asked more, a heavier first; the nearest of each.
 */
function drawnFaces(family: string, weight: number, italic: boolean): FontFace[] {
  const all = [...document.fonts].filter(
    (face) => face.family.replace(/^["']|["']$/g, '') === family,
  );
  const slanted = all.filter((face) => (face.style === 'italic') === italic);
  const faces = slanted.length > 0 ? slanted : all;
  const rank = (face: FontFace): number => {
    const [low, high] = weightsOf(face);
    if (low <= weight && weight <= high) return 0;
    const heavier = low > weight;
    const distance = heavier ? low - weight : weight - high;
    let order = heavier === weight > 500 ? 1 : 2;
    if (weight >= 400 && weight <= 500) order = heavier ? (low <= 500 ? 1 : 3) : 2;
    return order * 10_000 + distance;
  };
  const best = Math.min(...faces.map(rank));
  return faces.filter((face) => rank(face) === best);
}

function manifestOf(id: string): StylePackManifest {
  const found = BUILTIN_PACKS.find((entry) => entry.manifest.id === id);
  if (found === undefined) throw new Error(`${id} is not a built-in pack`);
  return found.manifest;
}

window.__lookChecks = {
  async whole(styles, placed, shape) {
    await loadHudFont();
    return drawWhole(new Map(styles.map((style) => [style.key, style])), placed, shape);
  },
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
    // A font whose faces did not load is measured in the next family of its list without a word.
    const [family] = videoFontFamily(font);
    const faces = drawnFaces(family!, weight, italic);
    if (faces.length === 0 || faces.some((face) => face.status !== 'loaded')) {
      const states = faces.length === 0 ? 'none declared' : faces.map((f) => f.status).join();
      throw new Error(
        `The faces of ${family} ${weight}${italic ? ' italic' : ''} did not load: ${states}`,
      );
    }
    return texts.map((text) => CanvasTextMetrics.measureText(text, style).width);
  },
  async run(request, options) {
    await loadHudFont();
    const manifest = manifestOf(request.pack);
    const results: LookMoment[] = [];
    const density = options.density ?? 1;
    // Every case starts with no picture of a shape kept, so that what it takes is its own.
    shapeTextures.clear();
    const drawnBefore = shapeTextures.drawn;
    await drawMoments(request, { manifest, sha256: null }, density, async ({ name, draw }) => {
      const shapes = {
        bytes: shapeTextures.bytes,
        count: shapeTextures.count,
        drawn: shapeTextures.drawn - drawnBefore,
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
        return;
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
    });
    return results;
  },

  async sheet(name) {
    return sheetPages(name);
  },
};
