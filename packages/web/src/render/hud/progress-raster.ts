/**
 * The song progress pie as pixels: the coverage of each texel by a disk, a ring or a sector is
 * worked out from signed distances, so the edge is a one-texel ramp of alpha. The pixels computed
 * here depend on the inputs alone, never on the GPU (the renderer draws without multisampling, so
 * vector shapes drawn the usual way have hard, jagged edges). Showing the texture at the output's
 * size is a bilinear minification by the GPU, which is not specified to the bit; on the machines
 * tried it gave the same pixels for the same frame every time.
 */

/** The coverage of a texel whose centre is `distance` inside an edge (negative: outside), 0..1. */
function ramp(distance: number): number {
  return Math.min(1, Math.max(0, distance + 0.5));
}

/** What the coverage of one texel is worked out for: the pixel centre from the shape's centre. */
interface Texel {
  readonly x: number;
  readonly y: number;
}

/** A shape's coverage (0..1) at a texel, in texel units from the shape's centre. */
export type Shape = (texel: Texel) => number;

/** A filled disk of `radius` texels. */
export function disk(radius: number): Shape {
  return ({ x, y }) => ramp(radius - Math.hypot(x, y));
}

/** A ring: the band `width` texels wide whose outer edge is `outerRadius` texels from the centre. */
export function ring(outerRadius: number, width: number): Shape {
  const inner = outerRadius - width;
  return ({ x, y }) => {
    const distance = Math.hypot(x, y);
    return Math.min(ramp(outerRadius - distance), ramp(distance - inner));
  };
}

/**
 * The part of a disk of `radius` texels between the clockwise angles `start` and `end` (radians
 * from 12 o'clock; a sweep of a full turn or more is the whole disk). The straight edges are
 * antialiased by their distance too; the corner at the centre is a hair soft, which a pie's tip
 * can bear.
 */
export function sector(radius: number, start: number, end: number): Shape {
  const edge = disk(radius);
  const sweep = end - start;
  if (sweep >= 2 * Math.PI - 1e-9) return edge;
  if (sweep <= 0) return () => 0;
  // Unit normals of the two straight edges, pointing into the wedge, y down: the direction of an
  // angle `a` from 12 o'clock is (sin a, -cos a), the clockwise side of it (cos a, sin a).
  const n0 = { x: Math.cos(start), y: Math.sin(start) };
  const n1 = { x: -Math.cos(end), y: -Math.sin(end) };
  // Up to a half turn the wedge is where both edges' sides meet; beyond it, where either does.
  const both = sweep <= Math.PI;
  return (texel) => {
    const d0 = texel.x * n0.x + texel.y * n0.y;
    const d1 = texel.x * n1.x + texel.y * n1.y;
    const wedge = ramp(both ? Math.min(d0, d1) : Math.max(d0, d1));
    return Math.min(edge(texel), wedge);
  };
}

/** The largest of the shapes' coverages: their union. */
export function union(...shapes: readonly Shape[]): Shape {
  return (texel) => Math.max(...shapes.map((shape) => shape(texel)));
}

/** A colour with its alpha: `color` as 0xRRGGBB, `alpha` 0..1. */
export interface Paint {
  readonly color: number;
  readonly alpha: number;
}

/**
 * Fills `pixels` (RGBA, premultiplied, `size` × `size`, the shape's centre in the middle) with
 * `shape` in `paint`: the alpha of a texel is the shape's coverage times the paint's alpha.
 */
export function rasterize(pixels: Uint8Array, size: number, shape: Shape, paint: Paint): void {
  const red = (paint.color >> 16) & 0xff;
  const green = (paint.color >> 8) & 0xff;
  const blue = paint.color & 0xff;
  const half = size / 2;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const alpha = shape({ x: column + 0.5 - half, y: row + 0.5 - half }) * paint.alpha;
      const at = (row * size + column) * 4;
      pixels[at] = Math.round(red * alpha);
      pixels[at + 1] = Math.round(green * alpha);
      pixels[at + 2] = Math.round(blue * alpha);
      pixels[at + 3] = Math.round(255 * alpha);
    }
  }
}
