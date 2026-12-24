/**
 * Draws a text node of a style pack's frame, in layers where its glow, its outline or the theme's
 * shadow asks for them.
 */

import { CanvasTextMetrics, Container, FillGradient, Text } from 'pixi.js';
import type { TextStyle } from 'pixi.js';
import { ALIGN_SHARE, colourNumber, lineShift, radialLayout, stopPositions } from '@ord/core';
import type { FrameNode, FrameShadow, Gradient, TextFrame } from '@ord/core';
import { NodeView, shapePerUnit } from './pack-node-view.ts';
import type { ViewContext } from './pack-node-view.ts';
import { cssColour, drawPlate } from './pack-shapes.ts';
import type { Made } from './pack-shapes.ts';
import { ShapeLayer } from './shape-layer.ts';
import { densityOf, rasterPlate } from './shape-plan.ts';

/** Where in the text its anchor is, by its alignment (`baseline` is placed by its ascent instead). */
const ANCHOR_Y = { top: 0, middle: 0.5, baseline: 0, bottom: 1 } as const;

/** The room, in pixels, kept round the glyphs of a glow's layer for its blur to fade out in. */
function glowRoom(blur: number): number {
  return Math.ceil(blur * 2);
}

/** The room a theme's shadow needs round the glyphs; a style's own has the room it asked for. */
function shadowRoom(shadow: FrameShadow | null): number {
  if (shadow?.themed !== true) return 0;
  return Math.ceil(Math.hypot(shadow.x, shadow.y) + 2 * shadow.blur);
}

/** One layer of a text under its glyphs. */
type Layer =
  /** The theme's shadow of the letters and the edge round them, `edge` wide. */
  | { readonly kind: 'cast'; readonly shadow: FrameShadow; readonly edge: number }
  | { readonly kind: 'shadow'; readonly shadow: FrameShadow }
  | { readonly kind: 'glow'; readonly blur: number; readonly colour: FrameShadow['colour'] }
  | { readonly kind: 'outline'; readonly width: number; readonly colour: FrameShadow['colour'] };

/** Whether the glow or an outline of `node` is drawn under its glyphs. */
function isLayered({ glow, outline }: TextFrame): boolean {
  return glow !== undefined || (outline !== undefined && outline.joined !== true);
}

/**
 * The theme's shadow of `node` as a layer of its own, where drawing it with the glyphs would go
 * wrong. PixiJS casts a shadow from a stroke and from the fill one after the other, which doubles
 * it where the two overlap; a tint would colour it; a print has the glyphs' one shadow already.
 */
function castApart(node: TextFrame): Layer | null {
  const { shadow, outline, glow, gradient, tint, print } = node;
  if (shadow?.themed !== true) return null;
  const plain = [outline, glow, gradient, print].every((part) => part === undefined);
  if (plain && tint === null) return null;
  const edge = outline !== undefined && outline.colour.a > 0 ? outline.width : 0;
  return { kind: 'cast', shadow, edge };
}

/**
 * `node` with the theme's shadow as its picture has to cast it. A text pressed into its width is a
 * picture squeezed sideways, its shadow with it: cast that much further along, the shadow lies at
 * the set distance and angle.
 */
function withPressedShadow(node: TextFrame): TextFrame {
  const { shadow, shrink } = node;
  if (shadow?.themed !== true || node.shrinkBoth === true || shrink === 1) return node;
  return { ...node, shadow: { ...shadow, x: shadow.x / shrink } };
}

/** The shadow the style writes for `node`, or the second print it writes as one. */
function styleShadow(node: TextFrame): FrameShadow | null {
  return node.print ?? (node.shadow?.themed === true ? null : node.shadow);
}

/** The shadow the glyphs' own picture draws. */
function glyphShadow(node: TextFrame): FrameShadow | null {
  if (isLayered(node)) return null;
  return node.print ?? (castApart(node) === null ? node.shadow : null);
}

/** The layers of `node` from the back, none when the text is drawn as one `Text`. */
function layersOf(node: TextFrame): Layer[] {
  const cast = castApart(node);
  const layers: Layer[] = cast === null ? [] : [cast];
  if (!isLayered(node)) return layers;
  const { glow } = node;
  const outline = node.outline?.joined === true ? undefined : node.outline;
  const shadow = styleShadow(node);
  if (shadow !== null) layers.push({ kind: 'shadow', shadow });
  if (glow !== undefined) {
    for (let at = 0; at < glow.strength; at++) {
      layers.push({ kind: 'glow', blur: glow.blur, colour: glow.colour });
    }
  }
  if (outline !== undefined) {
    layers.push({ kind: 'outline', width: outline.width, colour: outline.colour });
  }
  return layers;
}

/** Sets the font, the lines and the room of `style` as the node has them. */
function setBase(style: TextStyle, node: TextFrame, context: ViewContext, padding: number): void {
  const base = context.measurer.style(node);
  const family = base.fontFamily;
  if (style.fontFamily !== family) style.fontFamily = family;
  if (style.fontSize !== node.size) style.fontSize = node.size;
  if (style.fontWeight !== base.fontWeight) style.fontWeight = base.fontWeight;
  if (style.fontStyle !== base.fontStyle) style.fontStyle = base.fontStyle;
  if (style.letterSpacing !== node.letterSpacing) style.letterSpacing = node.letterSpacing;
  // A text that wraps breaks into lines at its box's width (inside a word that is longer than
  // that) and aligns them as it is aligned; it is measured the same way (`PackTextMeasurer`).
  // (A text shrunk in both directions breaks at the width its shrunk size has room for.)
  const lineWidth = Math.max(1, node.shrinkBoth === true ? node.width / node.shrink : node.width);
  if (style.wordWrap !== node.wrap) style.wordWrap = node.wrap;
  if (node.wrap) {
    if (!style.breakWords) style.breakWords = true;
    if (style.wordWrapWidth !== lineWidth) style.wordWrapWidth = lineWidth;
  }
  // The line height is in sizes of the font (the text's own size, which a shrink scales along
  // with the line height); without one the font's own is used.
  const lineHeight = node.lineHeight === undefined ? 0 : node.lineHeight * node.size;
  if (style.lineHeight !== lineHeight) style.lineHeight = lineHeight;
  // Room round the glyphs for a shadow's blur (PixiJS's own padding of the text's picture).
  if (style.padding !== padding) style.padding = padding;
  const lineAlign = node.wrap ? node.align : 'left';
  if (style.align !== lineAlign) style.align = lineAlign;
}

/** The key of a shadow, to tell whether it changed (assigning one draws the text again). */
function shadowKey(shadow: FrameShadow): string {
  const { colour } = shadow;
  return `${shadow.x}|${shadow.y}|${shadow.blur}|${colour.r}|${colour.g}|${colour.b}|${colour.a}`;
}

/** The height of the font's box in the text's own units, before a shrink. */
function fontHeight(node: TextFrame): number {
  return (
    (node.ascent + node.descent) /
    ((node.shrinkBoth === true ? node.shrink : 1) * (node.fitScale ?? 1))
  );
}

/**
 * The room a stroke needs below the last line. PixiJS centres the glyphs in a line higher than the
 * font, but makes its picture no higher for the stroke there.
 */
function strokeRoom(node: TextFrame, strokeWidth: number): number {
  if (node.lineHeight === undefined) return 0;
  const line = node.lineHeight * node.size;
  const font = fontHeight(node);
  return Math.max(
    0,
    Math.ceil((line + font) / 2 + strokeWidth - Math.max(line, font + strokeWidth)),
  );
}

/** The text's PixiJS style for `shadow`. */
function dropShadowOf(shadow: FrameShadow): NonNullable<TextStyle['dropShadow']> {
  return {
    color: colourNumber(shadow.colour),
    alpha: shadow.colour.a,
    blur: shadow.blur,
    distance: Math.hypot(shadow.x, shadow.y),
    angle: Math.atan2(shadow.y, shadow.x),
  };
}

/**
 * A text of PixiJS that is one pass of a text's look. Assigning a style that is the same as the
 * one it has still draws the text again, so a pass only ever assigns what changed.
 */
class TextPass {
  readonly text = new Text({ text: '', style: { fontSize: 16 } });
  private shadowAt = '';
  private strokeAt = '';
  private fillAt = '';

  /** Draws the shadow `shadow` with the text, or none for null. */
  shadow(shadow: FrameShadow | null): void {
    const { style } = this.text;
    if (shadow === null) {
      if (style.dropShadow) style.dropShadow = false;
      this.shadowAt = '';
      return;
    }
    const key = shadowKey(shadow);
    if (key === this.shadowAt) return;
    this.shadowAt = key;
    style.dropShadow = dropShadowOf(shadow);
  }

  /** Draws a glow: a shadow that does not move. */
  glow(blur: number, colour: FrameShadow['colour']): void {
    this.shadow({ x: 0, y: 0, blur, colour });
  }

  /** Strokes the glyphs `width` wide in `colour`, joined round, or not at all for 0. */
  stroke(width: number, colour: number, alpha = 1): void {
    const key = width <= 0 ? '' : `${width}|${colour}|${alpha}`;
    if (key === this.strokeAt) return;
    this.strokeAt = key;
    this.text.style.stroke = (
      width <= 0 ? null : { color: colour, alpha, width, join: 'round' }
    ) as TextStyle['stroke'];
  }

  fill(colour: number): void {
    this.setFill(colour, String(colour));
  }

  /** Draws no glyphs of its own: the layer is only its shadow, glow or stroke. */
  hideFill(): void {
    this.setFill({ color: 0x000000, alpha: 0 }, 'hidden');
  }

  /** Sets what fills the glyphs, `key` naming it; the same key is not assigned again. */
  setFill(fill: TextStyle['fill'], key: string): void {
    if (key === this.fillAt) return;
    this.fillAt = key;
    this.text.style.fill = fill;
  }
}

/**
 * Puts `text` where its node's alignment says. PixiJS's anchor counts a shadow's distance, and a
 * stroke's width, in the size of the picture it holds: the distance of `shadow` is added back, and
 * a stroke, which is drawn half its width in from the picture's edge, is moved to where the
 * glyphs are without it. Neither ever moves the glyphs: they sit where the node's box and
 * alignment say. A baseline is the text's top less its ascent.
 */
function placeText(
  text: Text,
  node: TextFrame,
  shadow: FrameShadow | null,
  strokeWidth: number,
): void {
  const ax = ALIGN_SHARE[node.align];
  const ay = node.valign === 'baseline' ? 0 : ANCHOR_Y[node.valign];
  text.anchor.set(ax, ay);
  // Shrunk in both directions, the text is as much lower as it is narrower. A text made smaller
  // for its letter spacing (`fitScale`) is smaller in both directions on top of that, and the
  // measures the frame gives are those as drawn.
  const fit = node.fitScale ?? 1;
  const shrinkX = node.shrink * fit;
  const shrinkY = (node.shrinkBoth === true ? node.shrink : 1) * fit;
  text.scale.set(shrinkX, shrinkY);
  // PixiJS counts the distance in the picture's own size, which the scale then changes. Released
  // pictures have the styles' own shadows added back unscaled, so only the theme's is scaled.
  const distance = shadow === null ? 0 : Math.hypot(shadow.x, shadow.y);
  const themed = shadow?.themed === true;
  const growX = themed ? distance * shrinkX : distance;
  const growY = themed ? distance * shrinkY : distance;
  // A line height above the font's sets the glyphs lower in their line; the first baseline is
  // still the one that sits on the box's bottom edge.
  const lineHeight = node.lineHeight === undefined ? 0 : node.lineHeight * node.size * shrinkY;
  // The stroke adds its width to the picture's width, and to its height as far as the lines
  // are not already higher than the font plus the stroke.
  const font = fontHeight(node);
  const line = node.lineHeight === undefined ? font : node.lineHeight * node.size;
  const taller = Math.max(line, font + strokeWidth) - Math.max(line, font);
  const half = strokeWidth / 2;
  // A cap edge moves the glyphs from where the font's box holds them; core works out how far.
  const edge = node.capEdge ?? { shiftX: 0, shiftY: 0 };
  text.position.set(
    node.width * ax + growX * ax + (strokeWidth * ax - half) * shrinkX + edge.shiftX,
    (node.valign === 'baseline'
      ? node.height -
        node.ascent -
        lineShift(lineHeight, node.ascent, node.descent) -
        half * shrinkY
      : node.height * ay + growY * ay + (taller * ay - half) * shrinkY) + edge.shiftY,
  );
}

export class TextView extends NodeView {
  private readonly main = new TextPass();
  /** The passes under the glyphs, from the back, as many as `layersOf` gives. */
  private layers: TextPass[] = [];
  /** The plate under the text, made when the text has one (it is the first thing drawn). */
  private plate: Container | null = null;
  private plateLayer: ShapeLayer | null = null;
  private plateKey = '';
  private plateMade: Made = null;
  /** The gradient that fills the glyphs, with what it was made from. */
  private gradient: FillGradient | null = null;
  private gradientKey = '';

  constructor() {
    super();
    this.display.addChild(this.main.text);
  }

  matches(node: FrameNode): boolean {
    return node.type === 'text';
  }

  update(given: FrameNode, context: ViewContext): void {
    if (given.type !== 'text') return;
    const node = withPressedShadow(given);
    this.place(node);
    this.#plate(node, context);
    const layers = layersOf(node);
    this.#syncLayers(layers.length);
    const bleed = node.bleed ?? 0;
    const shadow = glyphShadow(node);
    const joined = node.outline?.joined === true ? node.outline : null;
    // A stroke is centred on the glyphs' edge: twice as wide as the outline outside them.
    const stroke = joined === null ? 0 : joined.width * 2;
    this.#draw(this.main, node, context, Math.max(bleed, shadowRoom(shadow)), shadow, stroke);
    this.main.stroke(stroke, joined === null ? 0 : colourNumber(joined.colour));
    this.main.shadow(shadow);
    this.#glyphs(node);
    for (const [at, layer] of layers.entries()) {
      this.#layer(this.layers[at]!, layer, node, context, bleed);
    }
  }

  /** The text, its font and its place; `stroke` is its stroke's width. */
  #draw(
    pass: TextPass,
    node: TextFrame,
    context: ViewContext,
    padding: number,
    shadow: FrameShadow | null,
    stroke: number,
  ): void {
    const { text } = pass;
    setBase(text.style, node, context, padding + strokeRoom(node, stroke));
    if (text.text !== node.text) text.text = node.text;
    const resolution = Math.max(1, context.resolution);
    if (text.resolution !== resolution) text.resolution = resolution;
    placeText(text, node, shadow, stroke);
  }

  /** The glyphs' own fill: a colour, or a gradient over the lines' box. */
  #glyphs(node: TextFrame): void {
    const { text } = this.main;
    // A tint multiplies the drawn text, so a white text tinted differs at the glyph edges from
    // the same text filled with that colour.
    text.tint = node.tint === null ? 0xffffff : colourNumber(node.tint);
    const tintAlpha = node.tint === null ? 1 : node.tint.a;
    if (node.gradient === undefined || node.colourBox === undefined) {
      this.#dropGradient();
      this.main.fill(colourNumber(node.colour));
      text.alpha = node.colour.a * tintAlpha;
      return;
    }
    // The gradient's stops carry their own alpha.
    text.alpha = tintAlpha;
    this.#gradient(node, node.gradient, node.colourBox);
  }

  /**
   * Fills the glyphs with `gradient` spread over `box` (the node's coordinates). The fill is laid
   * in the coordinates of the text's picture, whose corner is where the anchor and the room round
   * the glyphs put it.
   */
  #gradient(node: TextFrame, gradient: Gradient, box: NonNullable<TextFrame['colourBox']>): void {
    const { text } = this.main;
    const { style } = text;
    // PixiJS keeps what it measures by text and style, so this is a lookup after the first frame.
    const measured = CanvasTextMetrics.measureText(node.text, style);
    const padding = style.padding;
    const resolution = text.resolution;
    // The picture is as big as the measured text and its room, rounded up to a whole pixel.
    const room = (size: number): number =>
      Math.ceil(Math.ceil(Math.max(1, size) + 2 * padding) * resolution) / resolution - 2 * padding;
    const ax = text.anchor.x;
    const ay = text.anchor.y;
    const along = (value: number, origin: number, scale: number, anchored: number): number =>
      padding + anchored + (value - origin) / scale;
    const x = (value: number): number =>
      along(value, text.position.x, text.scale.x, ax * room(measured.width));
    const y = (value: number): number =>
      along(value, text.position.y, text.scale.y, ay * room(measured.height));
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const stops = gradient.stops;
    const positions = stopPositions(stops);
    let fill: FillGradient;
    let key: string;
    if (gradient.radial === true) {
      const { radius, offsets } = radialLayout(stops, box.width, box.height);
      // A circle in the picture's pixels: a text squeezed in width only (shrink x) has a scale that
      // is not the same both ways, and its circle is then slightly elliptical in the node's.
      const reach = radius / Math.max(text.scale.x, 1e-6);
      key = JSON.stringify([gradient, box, x(centre.x), y(centre.y), reach]);
      if (key === this.gradientKey) return;
      fill = new FillGradient({
        type: 'radial',
        center: { x: x(centre.x), y: y(centre.y) },
        innerRadius: 0,
        outerRadius: reach,
        colorStops: stops.map((stop, at) => ({
          offset: offsets[at]!,
          color: cssColour(stop.colour),
        })),
        textureSpace: 'global',
      });
    } else {
      const radians = (gradient.angle * Math.PI) / 180;
      const dx = Math.sin(radians);
      const dy = -Math.cos(radians);
      const half = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
      const from = { x: x(centre.x - dx * half), y: y(centre.y - dy * half) };
      const to = { x: x(centre.x + dx * half), y: y(centre.y + dy * half) };
      key = JSON.stringify([gradient, box, from, to]);
      if (key === this.gradientKey) return;
      fill = new FillGradient({
        type: 'linear',
        start: from,
        end: to,
        colorStops: stops.map((stop, at) => ({
          offset: positions[at]!,
          color: cssColour(stop.colour),
        })),
        textureSpace: 'global',
      });
    }
    this.gradientKey = key;
    this.main.setFill(fill, 'gradient');
    this.gradient?.destroy();
    this.gradient = fill;
  }

  #dropGradient(): void {
    if (this.gradient === null) return;
    this.gradient.destroy();
    this.gradient = null;
    this.gradientKey = '';
  }

  /** Keeps as many passes under the glyphs as there are layers. */
  #syncLayers(count: number): void {
    while (this.layers.length < count) {
      const pass = new TextPass();
      // Under the glyphs, over the plate and the layers made before.
      this.display.addChildAt(pass.text, (this.plate === null ? 0 : 1) + this.layers.length);
      this.layers.push(pass);
    }
    for (const pass of this.layers.splice(count)) pass.text.destroy();
  }

  /** One layer: the same text, in the look that makes the layer. */
  #layer(pass: TextPass, layer: Layer, node: TextFrame, context: ViewContext, bleed: number): void {
    const { text } = pass;
    // The tint multiplies the glyphs and what is round them; the outline is its own colour.
    const tint = node.tint === null ? 0xffffff : colourNumber(node.tint);
    const alpha = node.colour.a * (node.tint === null ? 1 : node.tint.a);
    switch (layer.kind) {
      case 'cast': {
        const { shadow, edge } = layer;
        const room = Math.max(bleed, shadowRoom(shadow));
        this.#draw(pass, node, context, room, shadow, edge * 2);
        // Cast at full strength from a shape that is not seen, the strength being the picture's: the
        // edge's shadow and the fill's then do not double where solid. Soft rims still add a little.
        pass.stroke(edge * 2, 0x000000, 0);
        pass.shadow({ ...shadow, colour: { ...shadow.colour, a: 1 } });
        pass.hideFill();
        text.tint = 0xffffff;
        const glyphs = node.gradient === undefined ? node.colour.a : 1;
        text.alpha = shadow.colour.a * glyphs * (node.tint === null ? 1 : node.tint.a);
        return;
      }
      case 'shadow':
        this.#draw(pass, node, context, bleed, layer.shadow, 0);
        pass.stroke(0, 0);
        pass.shadow(layer.shadow);
        // Only the shadow shows: the glyphs are the top layer's, translucent or not.
        pass.hideFill();
        text.tint = tint;
        text.alpha = alpha;
        return;
      case 'glow':
        this.#draw(pass, node, context, Math.max(bleed, glowRoom(layer.blur)), null, 0);
        pass.stroke(0, 0);
        pass.glow(layer.blur, layer.colour);
        pass.hideFill();
        text.tint = tint;
        text.alpha = alpha;
        return;
      case 'outline':
        // The outline is as wide outside the glyphs as it says; a stroke is centred on their edge,
        // so it is twice that wide.
        this.#draw(pass, node, context, bleed, null, layer.width * 2);
        pass.shadow(null);
        pass.stroke(layer.width * 2, colourNumber(layer.colour));
        pass.fill(colourNumber(layer.colour));
        text.tint = 0xffffff;
        text.alpha = layer.colour.a;
    }
  }

  /** The plate behind the text, drawn again only when it changes (or the density it is drawn at does). */
  #plate(node: TextFrame, context: ViewContext): void {
    const { plate } = node;
    if (plate === undefined) {
      if (this.plate === null) return;
      this.plateMade?.destroy();
      this.plateMade = null;
      this.plateLayer?.destroy();
      this.plateLayer = null;
      this.plate.destroy({ children: true });
      this.plate = null;
      this.plateKey = '';
      return;
    }
    if (this.plate === null) {
      this.plate = new Container();
      this.plateLayer = new ShapeLayer(this.plate);
      this.display.addChildAt(this.plate, 0);
    }
    const perUnit = shapePerUnit(context, node);
    const key = `${densityOf(perUnit)}|${JSON.stringify(plate)}`;
    if (key === this.plateKey) return;
    this.plateKey = key;
    this.plate.position.set(plate.x, plate.y);
    this.plateMade?.destroy();
    this.plateMade = null;
    const layer = this.plateLayer!;
    const smooth = rasterPlate(plate);
    if (smooth !== null) {
      layer.useRaster(smooth, perUnit);
      return;
    }
    layer.useGraphics();
    this.plateMade = drawPlate(layer.graphics, plate);
  }

  override destroy(): void {
    this.plateMade?.destroy();
    this.plateLayer?.destroy();
    this.gradient?.destroy();
    super.destroy();
  }
}
