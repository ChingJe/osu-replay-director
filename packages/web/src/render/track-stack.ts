import { AlphaFilter, Container, Rectangle } from 'pixi.js';
import type { FrameSize } from './layout.ts';

export interface DissolveSide {
  readonly track: number;
  readonly to: boolean;
  /** 0–1 of the mix. */
  readonly share: number;
}

/** PixiJS measures what a filter is on without the blur of a filter within, and would cut it off. */
export const filterAreaOf = ({ width, height }: FrameSize): Rectangle =>
  new Rectangle(0, 0, width, height);

class Dissolve {
  readonly display: Container;
  private readonly sides: readonly { readonly display: Container; readonly fade: AlphaFilter }[];
  private readonly whole: AlphaFilter;

  constructor(track: number, frame: FrameSize) {
    const whole = { alpha: 1, resolution: 'inherit', antialias: 'inherit' } as const;
    this.sides = (['normal', 'add'] as const).map((blendMode) => {
      const fade = new AlphaFilter({ blendMode, ...whole });
      const display = new Container({ filters: [fade] });
      display.filterArea = filterAreaOf(frame);
      return { display, fade };
    });
    this.whole = new AlphaFilter(whole);
    this.display = new Container({
      children: this.sides.map(({ display }) => display),
      filters: [this.whole],
      zIndex: track,
    });
    this.display.filterArea = filterAreaOf(frame);
  }

  private sideOf({ to }: DissolveSide) {
    return this.sides[to ? 1 : 0]!;
  }

  setShare(side: DissolveSide): void {
    this.sideOf(side).fade.alpha = side.share;
  }

  add(node: Container, side: DissolveSide): void {
    this.sideOf(side).display.addChild(node);
  }

  /** A filter costs a pass of its own: an empty side has none. */
  showFilled(): void {
    for (const { display } of this.sides) display.visible = display.children.length > 0;
    this.display.visible = this.sides.some(({ display }) => display.visible);
  }

  destroy(): void {
    for (const { fade } of this.sides) fade.destroy();
    this.whole.destroy();
    if (!this.display.destroyed) this.display.destroy({ children: true });
  }
}

export class TrackStack {
  /** Behind the play: what is on its track or on a lower one. */
  readonly under = new Container({ sortableChildren: true });
  readonly over = new Container({ sortableChildren: true });
  private readonly frame: FrameSize;
  private play = -1;
  /** In the order they were added, which those of one track keep. */
  private readonly sides = new Map<Container, DissolveSide | null>();
  private readonly dissolves = new Map<number, Dissolve>();

  constructor(frame: FrameSize) {
    this.frame = frame;
  }

  add(node: Container, track: number): void {
    node.zIndex = track;
    if (!this.sides.has(node)) node.once('destroyed', () => this.sides.delete(node));
    this.sides.delete(node);
    this.sides.set(node, null);
    this.put(node);
  }

  splitAt(track: number): void {
    if (track === this.play) return;
    this.play = track;
    this.arrange();
  }

  dissolve(node: Container, side: DissolveSide | null): void {
    const before = this.sides.get(node) ?? null;
    this.sides.set(node, side);
    if (side !== null) this.dissolveOn(side.track).setShare(side);
    if (before?.track !== side?.track || before?.to !== side?.to) this.arrange();
  }

  private dissolveOn(track: number): Dissolve {
    let made = this.dissolves.get(track);
    if (made === undefined) {
      made = new Dissolve(track, this.frame);
      this.dissolves.set(track, made);
    }
    return made;
  }

  private arrange(): void {
    for (const [node, side] of this.sides) {
      if (side === null) this.put(node);
      else this.dissolveOn(side.track).add(node, side);
    }
    for (const dissolve of this.dissolves.values()) {
      dissolve.showFilled();
      this.put(dissolve.display);
    }
  }

  private put(node: Container): void {
    (node.zIndex <= this.play ? this.under : this.over).addChild(node);
  }

  destroy(): void {
    for (const dissolve of this.dissolves.values()) dissolve.destroy();
  }
}
