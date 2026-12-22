// What PixiJS would put on a canvas, without WebGL: at any point, how much of each part is there.
import { AlphaFilter, BlurFilter, ColorMatrixFilter, Graphics, Sprite } from 'pixi.js';
import type { Container, Filter, Matrix, RenderTexture } from 'pixi.js';

/** How much of each part a point shows; what is missing to 1 is transparent. */
export type Pixel = ReadonlyMap<string, number>;

interface Point {
  readonly x: number;
  readonly y: number;
}
type Picture = (at: Point) => Pixel;

const NOTHING: Pixel = new Map();
const BLACK = '#000000';
/** The parts drawn by code of their own: each stands for a half transparent picture of the frame. */
const PARTS = /^(play|cursor|stamp|element .*)$/;
const PART_ALPHA = 0.5;

const covered = (pixel: Pixel): number => [...pixel.values()].reduce((sum, each) => sum + each, 0);

function sum(a: Pixel, b: Pixel, ofA = 1, ofB = 1): Pixel {
  const both = new Map<string, number>();
  for (const [part, amount] of a) both.set(part, amount * ofA);
  for (const [part, amount] of b) both.set(part, (both.get(part) ?? 0) + amount * ofB);
  return both;
}

const laidOn = (below: Pixel, pixel: Pixel, blend: string): Pixel =>
  sum(below, pixel, blend === 'add' ? 1 : 1 - covered(pixel));

function renamed(pixel: Pixel, name: (part: string) => string): Pixel {
  let all: Pixel = NOTHING;
  for (const [part, amount] of pixel) {
    all = sum(all, new Map([[part === BLACK ? part : name(part), amount]]));
  }
  return all;
}

/** What `filter` makes of a pixel, as it is set now, on a canvas `height` pixels high. */
function changeOf(filter: Filter, height: number): (pixel: Pixel) => Pixel {
  if (filter instanceof AlphaFilter) {
    const { alpha } = filter;
    return (pixel) => sum(NOTHING, pixel, 0, alpha);
  }
  if (filter instanceof BlurFilter) {
    const share = ((filter.strength / height) * 1080).toFixed(3);
    return (pixel) => renamed(pixel, (part) => `${part} blurred ${share}`);
  }
  if (filter instanceof ColorMatrixFilter) {
    const own = filter.matrix[0].toFixed(6);
    const { alpha } = filter;
    if (Number(own) === 1) return (pixel) => pixel;
    const coloured = (pixel: Pixel): Pixel => renamed(pixel, (part) => `${part} coloured ${own}`);
    return (pixel) => sum(pixel, coloured(pixel), 1 - alpha, alpha);
  }
  throw new Error('A filter the tests do not know');
}

function mapWithin(node: Container, root: Container): Matrix {
  node.updateLocalTransform();
  const own = node.localTransform.clone();
  return node === root || node.parent === null ? own : own.prepend(mapWithin(node.parent, root));
}

/** The canvas and the render textures of one WebGL context. */
export class FramePixels {
  readonly size: { readonly width: number; readonly height: number };
  private readonly pictures = new Map<unknown, Picture>();

  constructor(size: { readonly width: number; readonly height: number }) {
    this.size = size;
  }

  /** What `WebGLRenderer.render` does. `by` is told with the play it draws. */
  render(
    {
      container,
      target,
      clear,
      clearColor,
    }: {
      container: Container;
      target?: RenderTexture;
      clear?: boolean;
      clearColor?: unknown;
    },
    by = '',
  ): void {
    const key = target ?? null;
    const empty = clearColor === undefined ? new Map([[BLACK, 1]]) : NOTHING;
    const before =
      clear === false ? (this.pictures.get(key) ?? (() => NOTHING)) : (): Pixel => empty;
    this.pictures.set(key, this.paint(container, container, 1, 'normal', before, by));
  }

  /** The canvas `across` and `down` it (0 to 1). */
  at(across: number, down: number): Pixel {
    const { width, height } = this.size;
    return this.pictures.get(null)!({ x: across * width, y: down * height });
  }

  private paint(
    node: Container,
    root: Container,
    above: number,
    inherited: string,
    below: Picture,
    by: string,
  ): Picture {
    if (!node.visible || !node.includeInBuild) return below;
    const alpha = above * node.alpha;
    const blend = node.blendMode === 'inherit' ? inherited : node.blendMode;
    const filters = [...(node.filters ?? [])].filter((filter) => filter.enabled);
    const start: Picture = filters.length > 0 ? () => NOTHING : below;
    let drawn = start;
    const own = this.leaf(node, mapWithin(node, root), by);
    if (own !== null) {
      drawn = (at) => laidOn(start(at), sum(NOTHING, own(at), 0, alpha), blend);
    }
    if (!PARTS.test(node.label)) {
      const children = [...node.children] as Container[];
      if (node.sortableChildren) children.sort((a, b) => a.zIndex - b.zIndex);
      for (const child of children) drawn = this.paint(child, root, alpha, blend, drawn, by);
    }
    const mask = (node.mask ?? null) as Graphics | null;
    if (mask !== null) {
      const whole = drawn;
      const toMask = mapWithin(mask, root).invert();
      const box = mask.bounds.clone();
      drawn = (at) => {
        const { x, y } = toMask.apply(at);
        return (box.containsPoint(x, y) ? whole : start)(at);
      };
    }
    if (filters.length === 0) return drawn;
    const changes = filters.map((filter) => changeOf(filter, this.size.height));
    const last = filters.at(-1)!.blendMode;
    return (at) =>
      laidOn(
        below(at),
        changes.reduce((pixel, change) => change(pixel), drawn(at)),
        last,
      );
  }

  private leaf(node: Container, map: Matrix, by: string): Picture | null {
    const { height } = this.size;
    if (PARTS.test(node.label)) {
      const element = node.label.startsWith('element');
      if (element && !node.children.some((child) => child.visible)) return null;
      const place = [map.tx / height, map.ty / height, map.a / height]
        .map((each) => (each * 1080).toFixed(3))
        .join(',');
      const own = node.label === 'play' || node.label === 'cursor';
      const name = own
        ? `${node.label} ${by} ${place}`
        : !element
          ? node.label
          : `element ${/"name","(\w+)"/.exec(node.label)![1]!}`;
      return () => new Map([[name, PART_ALPHA]]);
    }
    const back = map.clone().invert();
    if (node instanceof Graphics) {
      const fill = node.context.instructions.findLast(({ action }) => action === 'fill');
      if (fill === undefined) return null;
      const { color, alpha } = (fill.data as { style: { color: number; alpha: number } }).style;
      const name = `#${color.toString(16).padStart(6, '0')}`;
      const box = node.bounds.clone();
      return (at) => {
        const { x, y } = back.apply(at);
        return box.containsPoint(x, y) ? new Map([[name, alpha]]) : NOTHING;
      };
    }
    if (!(node instanceof Sprite)) return null;
    const { texture } = node;
    const { width, height: tall } = texture;
    const [left, top] = [node.anchor.x * width, node.anchor.y * tall];
    const kept = this.pictures.get(texture);
    return (at) => {
      const local = back.apply(at);
      const [x, y] = [local.x + left, local.y + top];
      if (x < 0 || y < 0 || x > width || y > tall) return NOTHING;
      return kept?.({ x, y }) ?? new Map([[`picture at ${x.toFixed(2)},${y.toFixed(2)}`, 1]]);
    };
  }
}
