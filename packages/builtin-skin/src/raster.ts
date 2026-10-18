/**
 * A small software rasteriser for the built-in skin images.
 *
 * Shapes are described by signed distance functions (negative inside) and
 * turned into anti-aliased coverage with a one-pixel ramp. Everything is
 * plain floating-point arithmetic, so the same input always gives the same
 * pixels on every platform. Colours are composited "source over" in
 * premultiplied form, like a 2D canvas.
 */

/** A colour with components in 0..1. */
export interface Colour {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** Signed distance from a point to a shape, in pixels; negative inside. */
export type Sdf = (x: number, y: number) => number;

/** Parses `#rgb`, `#rrggbb` or `#rrggbbaa`. */
export function hex(value: string, alpha = 1): Colour {
  let digits = value.replace(/^#/, '');
  if (digits.length === 3) digits = [...digits].map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(digits)) throw new Error(`Bad colour: ${value}`);
  const n = (i: number): number => parseInt(digits.slice(i, i + 2), 16) / 255;
  const a = digits.length === 8 ? n(6) : 1;
  return { r: n(0), g: n(2), b: n(4), a: a * alpha };
}

export function withAlpha(colour: Colour, alpha: number): Colour {
  return { ...colour, a: colour.a * alpha };
}

/** Converts a colour to the 0-255 integer triple used by `skin.ini`. */
export function toRgb255(colour: Colour): [number, number, number] {
  return [Math.round(colour.r * 255), Math.round(colour.g * 255), Math.round(colour.b * 255)];
}

// ---------------------------------------------------------------- shapes

export function disc(cx: number, cy: number, radius: number): Sdf {
  return (x, y) => Math.hypot(x - cx, y - cy) - radius;
}

/** A circle outline whose centre line has the given radius. */
export function ring(cx: number, cy: number, radius: number, width: number): Sdf {
  return (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - radius) - width / 2;
}

/** An axis-aligned rectangle with rounded corners. */
export function roundRect(
  left: number,
  top: number,
  width: number,
  height: number,
  radius: number,
): Sdf {
  const cx = left + width / 2;
  const cy = top + height / 2;
  const hx = width / 2 - radius;
  const hy = height / 2 - radius;
  return (x, y) => {
    const qx = Math.abs(x - cx) - hx;
    const qy = Math.abs(y - cy) - hy;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    return outside + Math.min(Math.max(qx, qy), 0) - radius;
  };
}

/** A point list; consecutive points are joined by straight segments. */
export type Polyline = readonly (readonly [number, number])[];

/** Points along a circular arc from angle `a0` to `a1` (radians, y down). */
export function arcPoints(
  cx: number,
  cy: number,
  radius: number,
  a0: number,
  a1: number,
): [number, number][] {
  // Chords of at most ~1.5 px keep the sagitta far below a tenth of a pixel.
  const steps = Math.max(8, Math.ceil((Math.abs(a1 - a0) * radius) / 1.5));
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    points.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  return points;
}

/** Strokes a set of polylines with round caps and joins. */
export function strokes(lines: readonly Polyline[], width: number): Sdf {
  const segments: number[] = [];
  for (const line of lines) {
    if (line.length === 1) {
      const [x, y] = line[0]!;
      segments.push(x, y, x, y);
    }
    for (let i = 1; i < line.length; i++) {
      const [x0, y0] = line[i - 1]!;
      const [x1, y1] = line[i]!;
      segments.push(x0, y0, x1, y1);
    }
  }
  const half = width / 2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < segments.length; i += 2) {
    minX = Math.min(minX, segments[i]!);
    maxX = Math.max(maxX, segments[i]!);
    minY = Math.min(minY, segments[i + 1]!);
    maxY = Math.max(maxY, segments[i + 1]!);
  }
  return (x, y) => {
    // Far from the bounding box the distance to the box is a good enough
    // lower bound: only distances below one pixel affect the coverage.
    const bx = Math.max(minX - x, 0, x - maxX);
    const by = Math.max(minY - y, 0, y - maxY);
    const boxDistance = Math.hypot(bx, by) - half;
    if (boxDistance > 2) return boxDistance;
    let best = Infinity;
    for (let i = 0; i < segments.length; i += 4) {
      const ax = segments[i]!;
      const ay = segments[i + 1]!;
      const dx = segments[i + 2]! - ax;
      const dy = segments[i + 3]! - ay;
      const px = x - ax;
      const py = y - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + py * dy) / len2));
      const ex = px - dx * t;
      const ey = py - dy * t;
      const d2 = ex * ex + ey * ey;
      if (d2 < best) best = d2;
    }
    return Math.sqrt(best) - half;
  };
}

export function union(...shapes: Sdf[]): Sdf {
  return (x, y) => {
    let d = Infinity;
    for (const shape of shapes) d = Math.min(d, shape(x, y));
    return d;
  };
}

/** `shape` with `hole` cut out of it. */
export function subtract(shape: Sdf, hole: Sdf): Sdf {
  return (x, y) => Math.max(shape(x, y), -hole(x, y));
}

/** A shape moved by (dx, dy). */
export function translate(shape: Sdf, dx: number, dy: number): Sdf {
  return (x, y) => shape(x - dx, y - dy);
}

// ---------------------------------------------------------------- masks

/** Per-pixel coverage in 0..1. */
export class Mask {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  constructor(width: number, height: number, data?: Float32Array) {
    this.width = width;
    this.height = height;
    this.data = data ?? new Float32Array(width * height);
  }

  /** Rasterises a shape: coverage ramps from 1 to 0 across one pixel at the edge. */
  static fromSdf(width: number, height: number, shape: Sdf): Mask {
    const mask = new Mask(width, height);
    const data = mask.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const d = shape(x + 0.5, y + 0.5);
        data[y * width + x] = d <= -0.5 ? 1 : d >= 0.5 ? 0 : 0.5 - d;
      }
    }
    return mask;
  }

  /** A Gaussian blur, like a canvas shadow with `shadowBlur = 2 * sigma`. */
  blurred(sigma: number): Mask {
    if (sigma <= 0) return new Mask(this.width, this.height, this.data.slice());
    const radius = Math.ceil(sigma * 3);
    const kernel = new Float64Array(radius * 2 + 1);
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const v = Math.exp(-(i * i) / (2 * sigma * sigma));
      kernel[i + radius] = v;
      sum += v;
    }
    for (let i = 0; i < kernel.length; i++) kernel[i]! /= sum;
    const { width, height } = this;
    const temp = new Float32Array(width * height);
    const out = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let acc = 0;
        const lo = Math.max(-radius, -x);
        const hi = Math.min(radius, width - 1 - x);
        for (let k = lo; k <= hi; k++) acc += this.data[row + x + k]! * kernel[k + radius]!;
        temp[row + x] = acc;
      }
    }
    for (let y = 0; y < height; y++) {
      const lo = Math.max(-radius, -y);
      const hi = Math.min(radius, height - 1 - y);
      for (let x = 0; x < width; x++) {
        let acc = 0;
        for (let k = lo; k <= hi; k++) acc += temp[(y + k) * width + x]! * kernel[k + radius]!;
        out[y * width + x] = acc;
      }
    }
    return new Mask(width, height, out);
  }
}

// ---------------------------------------------------------------- surface

/** Options for one drawing operation. */
export interface PaintOptions {
  /** Multiplies the colour's alpha (a canvas `globalAlpha`). */
  alpha?: number;
  /**
   * A canvas-style shadow drawn under the shape: the shape's coverage blurred
   * by `blur` (the canvas `shadowBlur`, i.e. twice the Gaussian sigma).
   */
  glow?: { colour: Colour; blur: number };
}

/** An RGBA image in premultiplied floating point. */
export class Surface {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new Error(`Bad surface size ${width}x${height}`);
    }
    this.data = new Float32Array(width * height * 4);
  }

  get cx(): number {
    return this.width / 2;
  }

  get cy(): number {
    return this.height / 2;
  }

  /** Composites a colour through a coverage mask. */
  composite(mask: Mask, colour: Colour, alpha = 1): void {
    const a0 = colour.a * alpha;
    if (a0 <= 0) return;
    const data = this.data;
    const m = mask.data;
    for (let i = 0; i < m.length; i++) {
      const a = m[i]! * a0;
      if (a <= 0) continue;
      const j = i * 4;
      const keep = 1 - a;
      data[j] = colour.r * a + data[j]! * keep;
      data[j + 1] = colour.g * a + data[j + 1]! * keep;
      data[j + 2] = colour.b * a + data[j + 2]! * keep;
      data[j + 3] = a + data[j + 3]! * keep;
    }
  }

  /** Fills a shape. */
  fill(shape: Sdf, colour: Colour, options: PaintOptions = {}): void {
    const mask = Mask.fromSdf(this.width, this.height, shape);
    const alpha = options.alpha ?? 1;
    if (options.glow) {
      this.composite(mask.blurred(options.glow.blur / 2), options.glow.colour, alpha * colour.a);
    }
    this.composite(mask, colour, alpha);
  }

  /** Draws another surface on top of this one at (dx, dy) (integers). */
  drawSurface(other: Surface, dx: number, dy: number, alpha = 1): void {
    for (let y = 0; y < other.height; y++) {
      const ty = y + dy;
      if (ty < 0 || ty >= this.height) continue;
      for (let x = 0; x < other.width; x++) {
        const tx = x + dx;
        if (tx < 0 || tx >= this.width) continue;
        const s = (y * other.width + x) * 4;
        const d = (ty * this.width + tx) * 4;
        const a = other.data[s + 3]! * alpha;
        if (a <= 0) continue;
        const keep = 1 - a;
        for (let c = 0; c < 3; c++)
          this.data[d + c] = other.data[s + c]! * alpha + this.data[d + c]! * keep;
        this.data[d + 3] = a + this.data[d + 3]! * keep;
      }
    }
  }

  /** Straight (non-premultiplied) 8-bit RGBA. */
  toRgba8(): Uint8Array {
    const out = new Uint8Array(this.width * this.height * 4);
    const data = this.data;
    for (let i = 0; i < out.length; i += 4) {
      const a = Math.min(1, Math.max(0, data[i + 3]!));
      const a8 = Math.round(a * 255);
      out[i + 3] = a8;
      if (a8 === 0) continue;
      for (let c = 0; c < 3; c++) {
        out[i + c] = Math.round(Math.min(1, Math.max(0, data[i + c]! / a)) * 255);
      }
    }
    return out;
  }
}
